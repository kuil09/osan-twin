import { get } from "node:https";
import { itsKey } from "@/lib/live/keys";
import { cached } from "@/lib/live/cache";
import { dataProxyBase } from "@/lib/live/proxy";
import { fetchJson } from "@/lib/live/sanitize";

export type ItsTrafficItem = {
  roadName?: string;
  speed?: string;
  travelTime?: string;
  createdDate?: string;
  linkId?: string;
};

export type ItsTrafficPayload = {
  fetchedAt: string | null;
  ageSeconds: number | null;
  stale: boolean;
  count: number;
  items: ItsTrafficItem[];
};

export type ItsEventsPayload = {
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

function measurementTime(value: string | undefined) {
  if (!value || !/^\d{14}$/.test(value)) return null;
  const kst = value.replace(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})$/, "$1-$2-$3T$4:$5:$6+09:00");
  return Number.isFinite(Date.parse(kst)) ? kst : null;
}

// The app and relay are mutually exclusive for speeds. No query-bearing URL
// enters Next's fetch cache. Never forward an error, header or upstream object.
function directSnapshot(text: string, key: string): ItsTrafficPayload | null {
  const decoded = JSON.parse(text.replace(/^\uFEFF/, ""));
  const root = decoded?.response ?? decoded;
  if (root?.header && !/^0+$/.test(String(root.header.resultCode))) return null;
  const raw = root?.body?.items;
  const rows = Array.isArray(raw) ? raw : raw?.item;
  const items: ItsTrafficItem[] = [];
  let oldest = Infinity;
  const now = Date.now();
  for (const row of Array.isArray(rows) ? rows : [rows]) {
    const roadName = typeof row?.roadName === "string" ? row.roadName.trim() : "";
    const speed = Number(row?.speed);
    const createdDate = String(row?.createdDate ?? "");
    const stamp = Date.parse(measurementTime(createdDate) ?? "");
    if (!Number.isFinite(stamp) || stamp > now || now - stamp >= lifetime(now)) continue;
    if (!/^[가-힣a-zA-Z0-9 ()·_.-]{1,90}$/.test(roadName) || roadName === "-" ||
        !Number.isFinite(speed) || speed <= 0 || speed > 200) continue;
    items.push({ roadName, speed: String(speed), createdDate });
    oldest = Math.min(oldest, stamp);
  }
  if (!items.length || JSON.stringify(items).includes(key)) return null;
  return { items, count: items.length, fetchedAt: new Date(oldest).toISOString(), stale: false, ageSeconds: 0 };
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

function lifetime(now: number) {
  return (new Date(now + 9 * 3600_000).getUTCHours() < 6 ? 180 : 60) * 60_000;
}

async function sharedTraffic(key: string): Promise<ItsTrafficPayload | null> {
  const { sql } = await import("@/lib/db");
  type Slot = { month_kst: string; calls: number; snapshot: ItsTrafficPayload | null };
  // A conditional UPDATE reserves one attempt across workers before any I/O.
  // A failed or interrupted call consumes the slot, but keeps the last sample.
  const [slot] = await sql<Slot>(`
    update its_traffic_refresh set
      calls = case when month_kst = to_char(now() at time zone 'Asia/Seoul','YYYY-MM') then calls+1 else 1 end,
      month_kst = to_char(now() at time zone 'Asia/Seoul','YYYY-MM'), attempted_at = now()
    where singleton and (calls < 900 or month_kst <> to_char(now() at time zone 'Asia/Seoul','YYYY-MM'))
      and (attempted_at is null or attempted_at <= now() -
        case when extract(hour from now() at time zone 'Asia/Seoul') < 6
          then interval '3 hours' else interval '1 hour' end)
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

export async function getItsTraffic(host = ""): Promise<ItsTrafficPayload | null> {
  // A local/in-memory DB cannot enforce the shared production call budget.
  const key = process.env.DATABASE_URL?.trim() ? itsKey() : "";
  const base = key ? "" : relay(host);
  if (!key && !base) return null;
  const snapshot = await cached(key ? "its-traffic:shared" : `its-traffic:${base}`, 60_000, async () => {
    if (key) return sharedTraffic(key).catch(() => null);
    const payload = await fetchJson<ItsTrafficPayload>(`${base}/its/traffic`, 15000);
    const items = Array.isArray(payload.items) ? payload.items : [];
    // Do not make old link measurements fresh by using the relay download time.
    const stamps = items.map(item => Date.parse(measurementTime(item.createdDate) ?? "")).filter(Number.isFinite);
    const oldest = stamps.reduce((a, b) => Math.min(a, b), Infinity);
    return {
      fetchedAt: Number.isFinite(oldest) ? new Date(oldest).toISOString() : payload.fetchedAt,
      ageSeconds: payload.ageSeconds ?? null,
      stale: Boolean(payload.stale),
      count: items.length,
      items,
    };
  });
  if (!snapshot) return null;
  const now = Date.now();
  const stamp = Date.parse(snapshot.fetchedAt ?? "");
  const valid = Number.isFinite(stamp) && stamp <= now;
  const ageSeconds = valid ? Math.max(snapshot.ageSeconds ?? 0, Math.floor((now - stamp) / 1000)) : null;
  return {
    ...snapshot,
    fetchedAt: valid ? snapshot.fetchedAt : null,
    ageSeconds,
    stale: snapshot.stale || ageSeconds == null || ageSeconds * 1000 >= lifetime(now),
  };
}

export async function getItsEvents(host = ""): Promise<ItsEventsPayload | null> {
  const base = relay(host);
  if (!base) return null;
  return cached(`its-events:${base}`, 15 * 60_000, async () => {
    try {
      const payload = await fetchJson<{ stale?: boolean; fetchedAt?: string | null; items?: Array<Record<string, unknown>>; body?: { items?: Array<Record<string, unknown>> }; error?: string }>(
        `${base}/its/events`,
        15000,
      );
      if (payload.error) return { fetchedAt: null, items: [], unavailable: true };
      const items = payload.items ?? payload.body?.items ?? [];
      return { fetchedAt: payload.fetchedAt ?? null, stale: Boolean(payload.stale), items: Array.isArray(items) ? items : [] };
    } catch {
      return { fetchedAt: null, items: [], unavailable: true };
    }
  });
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
