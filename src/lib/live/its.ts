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

export async function getItsTraffic(host = ""): Promise<ItsTrafficPayload | null> {
  const base = relay(host);
  if (!base) return null;
  const snapshot = await cached(`its-traffic:${base}`, 60_000, async () => {
    const payload = await fetchJson<ItsTrafficPayload>(`${base}/its/traffic`, 15000);
    const items = Array.isArray(payload.items) ? payload.items : [];
    // ITS supplies one KST measurement timestamp per link. Only use it as
    // the snapshot time if all links agree, otherwise retain the relay time.
    const stamp = items[0]?.createdDate;
    const measured = stamp && items.every(item => item.createdDate === stamp) ? measurementTime(stamp) : null;
    const fetchedAt = measured ?? (Number.isFinite(Date.parse(payload.fetchedAt ?? "")) ? payload.fetchedAt : null);
    return {
      fetchedAt,
      ageSeconds: payload.ageSeconds ?? null,
      stale: Boolean(payload.stale),
      count: items.length,
      items,
    };
  });
  // Match the relay's KST day/night refresh policy even on a local cache hit.
  const now = Date.now();
  const interval = new Date(now + 9 * 3600_000).getUTCHours() < 6 ? 180 : 60;
  const ageSeconds = snapshot.fetchedAt
    ? Math.max(snapshot.ageSeconds ?? 0, Math.floor((now - Date.parse(snapshot.fetchedAt)) / 1000))
    : snapshot.ageSeconds;
  return {
    ...snapshot,
    ageSeconds,
    stale: snapshot.stale || !snapshot.fetchedAt || ageSeconds == null || ageSeconds >= interval * 60,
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
