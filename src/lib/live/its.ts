import { get } from "node:https";
import { itsKey } from "@/lib/live/keys";
import { TRAFFIC_MAX_AGE, itsExpiresAt, trafficRecheckAt } from "@/lib/live/traffic-time";
import { cached, peekCache } from "@/lib/live/cache";
import { dataProxyBase } from "@/lib/live/proxy";
import { fetchGatewayText } from "@/lib/live/sanitize";

export type ItsTrafficItem = {
  roadName?: string;
  speed?: string;
  travelTime?: string;
  createdDate?: string;
  linkId?: string;
};

export type ItsTrafficPayload = {
  refreshFailed?: boolean;
  fetchedAt: string | null;
  ageSeconds: number | null;
  stale: boolean;
  count: number;
  items: ItsTrafficItem[];
};

export type ItsEventsPayload = {
  refreshFailed?: boolean;
  fetchedAt: string | null;
  items: Array<Record<string, unknown>>;
  unavailable?: boolean;
  stale?: boolean;
};

function relay(host: string) {
  if (process.env.DATA_PROXY_BASE !== undefined) return dataProxyBase();
  const domain = host.split(",")[0].trim().toLowerCase().replace(/:443$/, "");
  return process.env.VERCEL_ENV === "production" && domain === "osan-twin.vercel.app"
    ? "https://osan-twin-data.under-09.workers.dev" : "";
}

function measurementTime(value: unknown) {
  const digits = String(value ?? "");
  if (!/^\d{14}$/.test(digits)) return NaN;
  const local = digits.replace(/(....)(..)(..)(..)(..)(..)/, "$1-$2-$3T$4:$5:$6");
  const stamp = Date.parse(local + "+09:00");
  // Date.parse otherwise rolls Feb 30 or 24:00 into a different date.
  return Number.isFinite(stamp) && new Date(stamp + 9 * 3600_000).toISOString().slice(0, 19) === local ? stamp : NaN;
}

// Validate at ingestion and after every cache read. Neither the CDN
// response date nor the relay download time is an observation.
function currentSpeeds(rows: ItsTrafficItem[], now: number, checked = now): ItsTrafficPayload | null {
  const items: ItsTrafficItem[] = [];
  let oldest = Infinity;
  for (const row of rows) {
    const roadName = typeof row?.roadName === "string" ? row.roadName.trim() : "";
    const speed = Number(row?.speed);
    const createdDate = String(row?.createdDate ?? "");
    const stamp = measurementTime(createdDate);
    if (!Number.isFinite(stamp) || stamp > checked || stamp > now || now - stamp >= TRAFFIC_MAX_AGE) continue;
    if (!/^[가-힣a-zA-Z0-9 ()·_.-]{1,90}$/.test(roadName) || roadName === "-" ||
        !Number.isFinite(speed) || speed <= 0 || speed > 200) continue;
    items.push({ roadName, speed: String(speed), createdDate });
    oldest = Math.min(oldest, stamp);
  }
  return items.length ? {
    items, count: items.length, fetchedAt: new Date(oldest).toISOString(),
    stale: false, ageSeconds: Math.floor((now - oldest) / 1000),
  } : null;
}

// The app and relay are mutually exclusive for speeds. No query-bearing URL
// enters Next's fetch cache. Never forward an error, header or upstream object.
function directSnapshot(text: string, key: string): ItsTrafficPayload | null {
  const decoded = JSON.parse(text.replace(/^\uFEFF/, ""));
  const root = decoded?.response ?? decoded;
  if (root?.header && !/^0+$/.test(String(root.header.resultCode))) return null;
  const raw = root?.body?.items;
  const rows = Array.isArray(raw) ? raw : raw?.item;
  const snapshot = currentSpeeds(Array.isArray(rows) ? rows : [rows], Date.now());
  return snapshot && !JSON.stringify(snapshot.items).includes(key) ? snapshot : null;
}

function requestSpeeds(key: string): Promise<ItsTrafficPayload | null> {
  const query = new URLSearchParams({
    apiKey: key, type: "all", getType: "json",
    minX: "126.995076", maxX: "127.103692", minY: "37.125312", maxY: "37.200205",
  });
  return new Promise(resolve => {
    const req = get({
      hostname: "openapi.its.go.kr", port: 9443, path: "/newTrafficInfo?" + query,
      signal: AbortSignal.timeout(8000), headers: { Accept: "application/json" },
    }, res => {
      res.on("error", () => resolve(null));
      if (res.statusCode !== 200) {
        res.destroy();
        resolve(null);
        return;
      }
      res.setEncoding("utf8");
      let text = "";
      res.on("data", chunk => {
        text += chunk;
        if (text.length > 5 * 1024 * 1024) {
          res.destroy();
          resolve(null);
        }
      });
      res.on("end", () => {
        try { resolve(directSnapshot(text, key)); } catch { resolve(null); }
      });
    });
    req.on("error", () => resolve(null));
  });
}

async function sharedTraffic(key: string): Promise<ItsTrafficPayload | null> {
  const { sql } = await import("@/lib/db");
  type Slot = { month_kst: string; calls: number; snapshot: ItsTrafficPayload | null };
  // A conditional UPDATE reserves one attempt across workers before any I/O.
  // A failed or interrupted call consumes the slot, but keeps the last sample.
  // Migration 003 caps this separate, non-relay counter at 900. The final
  // allowance interval (900 - 30 + 1) must start before the KST month ends.
  const [slot] = await sql<Slot>(`
    with clock as (select now() at time zone 'Asia/Seoul' as kst),
      budget as (select to_char(kst,'YYYY-MM') as month,
        30 + floor((900 - 30 + 1) * extract(epoch from kst - date_trunc('month', kst))
          / extract(epoch from (date_trunc('month', kst) + interval '1 month') - date_trunc('month', kst))) as allowance
        from clock)
    update its_traffic_refresh set
      calls = case when month_kst = budget.month then calls+1 else 1 end,
      month_kst = budget.month, attempted_at = now()
    from budget
    where singleton and (month_kst <> budget.month or calls < least(900, budget.allowance))
      and (attempted_at is null or attempted_at <= now() - interval '5 minutes')
    returning month_kst, calls, snapshot`);
  if (!slot) {
    const [prior] = await sql<Slot>("select snapshot from its_traffic_refresh where singleton");
    return prior?.snapshot ?? null;
  }
  const fresh = await requestSpeeds(key).catch(() => null);
  if (!fresh?.fetchedAt) return slot.snapshot;
  if (slot.snapshot?.fetchedAt && Date.parse(fresh.fetchedAt) <= Date.parse(slot.snapshot.fetchedAt)) return slot.snapshot;
  await sql("update its_traffic_refresh set snapshot=$1::jsonb where singleton and month_kst=$2 and calls=$3",
    [JSON.stringify(fresh), slot.month_kst, slot.calls]);
  return fresh;
}

type RelayCheck<T> = { sample: T | null; retryAt: number; requestedHold?: boolean };

// Cache attempts independently of sample time. Negative observations never
// erase a prior good reading or move its original expiry forward.
async function relayObservation<T extends { fetchedAt: string | null }>(
  key: string, url: string, parse: (raw: unknown) => T | null,
): Promise<(T & { refreshFailed?: boolean }) | null> {
  const prior = peekCache<RelayCheck<T>>(key);
  const check = prior && prior.retryAt > Date.now() ? prior : await cached<RelayCheck<T>>(key, 60_000, async () => {
    let retry = 0, requestedHold = false;
    try {
      const response = await fetchGatewayText(url, 15_000);
      if (response.ok) {
        const raw = JSON.parse(response.text);
        const sample = parse(raw);
        if (sample) return { sample: raw?.lastRefreshError ? { ...sample, refreshFailed:true } : sample, retryAt: 0 };
      } else if (response.status === 429 || response.status === 503) {
        const raw = response.headers.get("Retry-After")?.trim() ?? "";
        const seconds = /^\d+$/.test(raw);
        retry = seconds ? Date.now() + Number(raw) * 1000 :
          /^[a-z]{3,9},? /i.test(raw) ? Date.parse(raw) : 0;
        // Date.parse also accepts arbitrary prose. Publish only delta-seconds
        // or a canonical HTTP date while preserving the relay's own cooldown.
        requestedHold = Number.isSafeInteger(retry) && (seconds || new Date(retry).toUTCString() === raw);
      }
    } catch {
      // Transport and decoding errors are not an observation of zero events.
    }
    const now = Date.now();
    const retryAt = Math.max(now + 60_000, Number.isSafeInteger(retry) ? Math.min(retry, now + 86_400_000) : 0);
    return { sample: prior?.sample ?? null, retryAt, requestedHold: requestedHold && retry > now };
  });
  return check.sample && check.retryAt ? { ...check.sample, refreshFailed: true } : check.sample;
}

// Inspect only this relay's existing cache entry. Never issue a diagnostic
// request, expose a reason, or apply an incident hold to the road feed.
export function trafficRetryAt(host = "", now = Date.now()) {
  if (process.env.DATABASE_URL?.trim() && itsKey()) return;
  const base = relay(host);
  if (!base) return;
  const check = peekCache<RelayCheck<ItsTrafficPayload>>("its-traffic:" + base);
  return check?.requestedHold ? trafficRecheckAt(check.retryAt, now) : undefined;
}

export async function getItsTraffic(host = ""): Promise<ItsTrafficPayload | null> {
  // A local/in-memory DB cannot enforce the shared production call budget.
  const key = process.env.DATABASE_URL?.trim() ? itsKey() : "";
  const base = key ? "" : relay(host);
  if (!key && !base) return null;
  const cacheKey = key ? "its-traffic:shared" : `its-traffic:${base}`;
  const snapshot = key ? await cached(cacheKey, 60_000, async () => {
    const data = await sharedTraffic(key);
    if (!data) throw new Error("No current traffic");
    return data;
  }).catch(() => peekCache<ItsTrafficPayload>(cacheKey)) :
    await relayObservation<ItsTrafficPayload>(cacheKey, `${base}/its/traffic`, raw => {
      const payload = raw as ItsTrafficPayload & { error?: string; unavailable?: boolean };
      const now = Date.now();
      if (payload.error || payload.unavailable || payload.stale || !Array.isArray(payload.items) ||
          itsExpiresAt(payload.fetchedAt, now) <= now) return null;
      return currentSpeeds(payload.items, now, Date.parse(payload.fetchedAt ?? ""));
    });
  const fresh = snapshot && !snapshot.stale ? currentSpeeds(snapshot.items, Date.now()) : null;
  return fresh && snapshot?.refreshFailed ? { ...fresh, refreshFailed: true } : fresh;
}

export async function getItsEvents(host = ""): Promise<ItsEventsPayload | null> {
  const base = relay(host);
  if (!base) return null;
  const snapshot = await relayObservation<ItsEventsPayload>(`its-events:${base}`, `${base}/its/events`, raw => {
    const payload = raw as ItsEventsPayload & { body?: { items?: ItsEventsPayload["items"] }; error?: string };
    const items = payload.items ?? payload.body?.items;
    if (payload.error || payload.unavailable || payload.stale || !Array.isArray(items) ||
        items.some(item => !item || typeof item !== "object" || Array.isArray(item) || item.stale) ||
        itsExpiresAt(payload.fetchedAt) <= Date.now()) return null;
    return { fetchedAt: payload.fetchedAt, items, stale: false };
  });
  return snapshot && itsExpiresAt(snapshot.fetchedAt) > Date.now() ? snapshot : null;
}

export function roadAverages(items: ItsTrafficItem[]) {
  const byRoad = new Map<string, { sum: number; count: number }>();
  for (const item of items) {
    const road = item.roadName?.trim();
    const speed = Number(item.speed);
    if (!road || road === "-" || !Number.isFinite(speed) || speed <= 0) continue;
    const group = byRoad.get(road) ?? { sum: 0, count: 0 };
    group.sum += speed;
    group.count++;
    byRoad.set(road, group);
  }
  return [...byRoad].map(([road, { sum, count }]) => ({ road, speed: Math.round(sum / count) }))
    .sort((a, b) => a.speed - b.speed);
}

export function slowRoads(items: ItsTrafficItem[], limit = 6) {
  return roadAverages(items).filter(item => item.speed > 0 && item.speed < 25).slice(0, limit);
}
