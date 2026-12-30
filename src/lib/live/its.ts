import { cached } from "@/lib/live/cache";
import { dataProxyBase, proxyUrl } from "@/lib/live/proxy";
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

export async function getItsTraffic(): Promise<ItsTrafficPayload | null> {
  if (!dataProxyBase()) return null;
  return cached("its-traffic", 10 * 60_000, async () => {
    const payload = await fetchJson<ItsTrafficPayload>(proxyUrl("/its/traffic"), 15000);
    return {
      fetchedAt: payload.fetchedAt ?? null,
      ageSeconds: payload.ageSeconds ?? null,
      stale: Boolean(payload.stale),
      count: payload.count ?? payload.items?.length ?? 0,
      items: Array.isArray(payload.items) ? payload.items : [],
    };
  });
}

export async function getItsEvents(): Promise<ItsEventsPayload | null> {
  if (!dataProxyBase()) return null;
  return cached("its-events", 15 * 60_000, async () => {
    try {
      const payload = await fetchJson<{ stale?: boolean; fetchedAt?: string | null; items?: Array<Record<string, unknown>>; body?: { items?: Array<Record<string, unknown>> }; error?: string }>(
        proxyUrl("/its/events"),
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

export function slowRoads(items: ItsTrafficItem[], limit = 6) {
  const byRoad = new Map<string, number[]>();
  for (const item of items) {
    const name = item.roadName?.trim();
    const speed = Number(item.speed);
    if (!name || !Number.isFinite(speed)) continue;
    const list = byRoad.get(name) ?? [];
    list.push(speed);
    byRoad.set(name, list);
  }
  return [...byRoad.entries()]
    .map(([road, speeds]) => ({
      road,
      speed: Math.round(speeds.reduce((sum, value) => sum + value, 0) / speeds.length),
    }))
    .filter((item) => item.speed > 0 && item.speed < 25)
    .sort((a, b) => a.speed - b.speed)
    .slice(0, limit);
}
