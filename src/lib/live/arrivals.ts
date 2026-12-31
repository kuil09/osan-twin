import { isFinalOnly } from "@/lib/osan-stops";
import { cached, peekCache } from "@/lib/live/cache";
import { busProxyBase } from "@/lib/live/proxy";
import { fetchGatewayText } from "@/lib/live/sanitize";
import { gatewayCode } from "@/lib/live/service-key";
import { stationTimetable, type StationRoute } from "@/lib/live/bus-schedule";

export type ArrivalItem = {
  route_id?: string;
  route_name: string | null;
  vehicle_type?: string;
  next_stop: string | null;
  predict_min: string | null;
  remain_stops: string | null;
  station_name: string | null;
  destination: string | null;
};

function localHost(host: string) {
  const name = host.split(",")[0]?.trim().split(":")[0]?.toLowerCase() ?? "";
  return !name || name === "localhost" || name === "127.0.0.1" || name === "::1" || name.endsWith(".local");
}

function arrivalUrl(stationId: string, host: string) {
  const flag = process.env.OSAN_LIVE_BUSES?.trim();
  if (process.env.OSAN_DISABLE_LIVE_BUSES?.trim() === "1" || flag === "0") return "";
  if (localHost(host) && flag !== "1") return "";
  const base = busProxyBase(host);
  return base ? base + "/gbis/arrival?stationId=" + stationId : "";
}

function textOrNull(value: unknown) {
  if (value == null) return null;
  const text = String(value).trim();
  return text ? text : null;
}

const ARRIVAL_TTL_MS = 120_000;
const limitReasons = new Set(["daily-budget", "paced", "quota-backoff", "upstream-code-22"]);

type ArrivalStatus = "limited" | "stale" | "unavailable" | "ok";

export function emptyArrivals(stationId: string, status: Exclude<ArrivalStatus, "ok"> = "unavailable") {
  return { station_id: stationId, status, arrivals: [] as ArrivalItem[], checked_at: null, live: false, refresh_at: null as string | null };
}

function isLimited(headers: Headers, status: number, code: string, text: string) {
  const limit = Number(headers.get("X-GBIS-Budget-Limit"));
  const used = Number(headers.get("X-GBIS-Budget-Used"));
  if (status === 429 || code === "22" || (limit > 0 && used >= limit && (status !== 200 || headers.get("X-Stale") === "1"))) return true;
  if (limitReasons.has(headers.get("X-Stale-Reason") ?? "")) return true;
  // Without a cached entry the relay sends the reason only in the 503 body.
  if (status !== 503) return false;
  try {
    return limitReasons.has(JSON.parse(text)?.reason);
  } catch {
    return false;
  }
}

async function loadArrivals(url: string) {
  const { headers, ok, status, text } = await fetchGatewayText(url, 10000);
  const code = gatewayCode(text);
  if (isLimited(headers, status, code, text)) {
    const now = Date.now();
    const limit = Number(headers.get("X-GBIS-Budget-Limit"));
    const exhausted = limit > 0 && Number(headers.get("X-GBIS-Budget-Used")) >= limit;
    const midnight = now - (now + 9 * 3_600_000) % 86_400_000 + 86_400_000;
    const retry = Math.min(600, Math.max(30, Number(headers.get("Retry-After")) || 90));
    return { status: "limited" as const, expiresAt: exhausted ? midnight : Math.min(midnight, now + retry * 1000) };
  }
  if (!ok) throw new Error("Arrival request failed");

  const now = Date.now();
  const fetched = Date.parse(headers.get("X-Fetched-At") ?? "");
  const age = Number(headers.get("X-Age"));
  if ((!Number.isFinite(fetched) || fetched > now + 30_000) &&
      (!headers.has("X-Age") || !Number.isFinite(age) || age < 0)) {
    return { status: "stale" as const, expiresAt: now + 30_000 };
  }
  const estimated = now - (Number.isFinite(age) && age > 0 ? age * 1000 : 0);
  const fetchedAt = Number.isFinite(fetched) ? Math.min(fetched, estimated) : estimated;
  const refresh = Number(headers.get("X-GBIS-Refresh-Seconds"));
  const ttl = Number.isFinite(refresh) && refresh > 0 ? refresh * 1000 : ARRIVAL_TTL_MS;
  const expiresAt = fetchedAt + ttl;
  if (headers.get("X-Stale") === "1" || headers.get("X-Cache") === "STALE" || now >= expiresAt) {
    return { status: "stale" as const, expiresAt: now + 15_000 };
  }
  if (!["0", "00", "4", "04"].includes(code)) throw new Error("Invalid arrival response");
  const payload = JSON.parse(text) as {
    response?: { msgBody?: { busArrivalList?: Array<Record<string, unknown>> | Record<string, unknown> } };
  };
  const empty = code === "4" || code === "04" || headers.get("X-Empty") === "1";
  const raw = empty ? [] : payload.response?.msgBody?.busArrivalList ?? [];
  const items = Array.isArray(raw) ? raw : [raw];
  return { status: "ok" as const, items, fetchedAt, expiresAt, recheckAt: now + 30_000 };
}

// GBIS mBusArrival: lowPlate belongs to the individual prediction, not the route.
const vehicleTypes = new Map([
  ["1","저상버스"], ["2","2층버스"], ["5","전세버스"], ["6","예약버스"], ["7","트롤리"],
]);

// Recompute on every read, including local cache hits. If the first bus has
// already passed, pair the following prediction with its own stop count.
function predictions(items: Record<string, unknown>[], elapsedMs: number, stationId: string, routes: StationRoute[]): ArrivalItem[] {
  const minutes = Math.max(0, Math.floor(elapsedMs / 60_000));
  const arrivals: ArrivalItem[] = [];
  for (const item of items) {
    const route = textOrNull(item?.routeName);
    if (!route || (item.stationId != null && String(item.stationId) !== stationId)) continue;
    const flag = textOrNull(item.flag)?.toUpperCase();
    if (flag === "STOP" || flag === "WAIT") continue;
    // Route names can be shared or abbreviated. Join only a known GBIS
    // route on this directed platform, never the prevailing direction.
    const id = textOrNull(item.routeId)?.replace(/^GGB/, "");
    if (id && isFinalOnly(stationId, "GGB" + id)) continue;
    const line = id && routes.find(r => r.id === "GGB" + id && r.route_no === route);
    for (const index of [1, 2]) {
      const prediction = textOrNull(item[`predictTime${index}`]);
      if (!prediction || !/^\d+$/.test(prediction)) continue;
      const eta = Number(prediction) - minutes;
      if (eta < 0) continue;
      const vehicle = vehicleTypes.get(String(item[`lowPlate${index}`]));
      arrivals.push({
        ...(vehicle && {vehicle_type:vehicle}),
        ...(line && { route_id: line.id }),
        route_name: route,
        next_stop: line ? line.next_stop : null,
        predict_min: String(eta),
        remain_stops: textOrNull(item[`locationNo${index}`]),
        station_name: textOrNull(item[`stationNm${index}`] ?? item.stationName),
        destination: textOrNull(item.routeDestName),
      });
      break;
    }
  }
  return arrivals.sort((a, b) => Number(a.predict_min) - Number(b.predict_min)).slice(0, 8);
}

async function liveArrivals(stationId: string, host: string, routes: StationRoute[]) {
  const url = arrivalUrl(stationId, host);
  if (!url) return emptyArrivals(stationId);
  // The relay's age and adaptive interval determine freshness. Use cached
  // with zero TTL solely to coalesce concurrent refreshes on expiry.
  const key = `arrival:${url}`;
  const hit = peekCache<Awaited<ReturnType<typeof loadArrivals>>>(key);
  // The active stop set can shrink during a long relay TTL. Check the
  // shared cache again after two minutes without bypassing its quota policy.
  const result = hit && hit.expiresAt > Date.now() && (hit.status !== "ok" ||
    Date.now() - hit.fetchedAt < ARRIVAL_TTL_MS || Date.now() < hit.recheckAt)
    ? hit
    : await cached(key, 0, () => loadArrivals(url)).catch(() => null);
  if (!result) return emptyArrivals(stationId);
  const refresh_at = new Date(result.expiresAt).toISOString();
  if (result.status !== "ok") return { ...emptyArrivals(stationId, result.status), refresh_at };
  const now = Date.now();
  // The relay may extend its polling interval to protect the GBIS quota.
  // Never present an old sample as a live prediction.
  if (now >= result.expiresAt || now - result.fetchedAt >= ARRIVAL_TTL_MS) {
    return { ...emptyArrivals(stationId, "stale"), refresh_at, checked_at: new Date(result.fetchedAt).toISOString() };
  }
  return {
    station_id: stationId,
    status: result.status,
    arrivals: predictions(result.items, now - result.fetchedAt, stationId, routes),
    checked_at: new Date(result.fetchedAt).toISOString(),
    live: true,
    refresh_at,
    source: "경기도 버스정보",
  };
}

export async function getStationArrivals(stationId: string, host: string, timetableOnly = false) {
  if (!/^\d{6,12}$/.test(stationId)) return emptyArrivals(stationId);
  const timetable = await stationTimetable(stationId, new Date(Date.now()), true, timetableOnly);
  if (!timetable) return emptyArrivals(stationId);
  if (timetableOnly) return { ...emptyArrivals(stationId), ...timetable };
  const live = await liveArrivals(stationId, host, timetable.routes).catch(() => emptyArrivals(stationId));
  return { ...live, ...timetable };
}
