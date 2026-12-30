import { cached } from "@/lib/live/cache";
import { dataProxyBase, proxyUrl } from "@/lib/live/proxy";
import { fetchGatewayText } from "@/lib/live/sanitize";
import { gatewayCode } from "@/lib/live/service-key";
import { isRelayOsanStop } from "@/lib/osan-stops";

export type ArrivalItem = {
  route_name: string | null;
  predict_min: string | null;
  remain_stops: string | null;
  station_name: string | null;
};

function localHost(host: string) {
  const name = host.split(",")[0]?.trim().split(":")[0]?.toLowerCase() ?? "";
  return !name || name === "localhost" || name === "127.0.0.1" || name === "::1" || name.endsWith(".local");
}

function liveAllowed(host: string) {
  if ((process.env.OSAN_DISABLE_LIVE_BUSES ?? "").trim() === "1") return false;
  if ((process.env.OSAN_LIVE_BUSES ?? "").trim() === "1") return Boolean(dataProxyBase());
  return !localHost(host) && Boolean(dataProxyBase());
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
  return { station_id: stationId, status, arrivals: [] as ArrivalItem[], checked_at: null, live: false };
}

function isLimited(headers: Headers, status: number, code: string, text: string) {
  const limit = Number(headers.get("X-GBIS-Budget-Limit"));
  const used = Number(headers.get("X-GBIS-Budget-Used"));
  if (status === 429 || code === "22" || (limit > 0 && used >= limit)) return true;
  if (limitReasons.has(headers.get("X-Stale-Reason") ?? "")) return true;
  // Without a cached entry the relay sends the reason only in the 503 body.
  if (status !== 503) return false;
  try {
    return limitReasons.has(JSON.parse(text)?.reason);
  } catch {
    return false;
  }
}

async function loadArrivals(stationId: string) {
  const url = proxyUrl("/gbis/arrival", { stationId });
  const { headers, ok, status, text } = await fetchGatewayText(url, 10000);
  const code = gatewayCode(text);
  if (isLimited(headers, status, code, text)) return { status: "limited" as const };
  if (!ok) throw new Error("Arrival request failed");

  const now = Date.now();
  const fetched = Date.parse(headers.get("X-Fetched-At") ?? "");
  const age = Number(headers.get("X-Age"));
  const estimated = now - (Number.isFinite(age) && age > 0 ? age * 1000 : 0);
  const fetchedAt = Number.isFinite(fetched) ? Math.min(fetched, now) : estimated;
  const refresh = Number(headers.get("X-GBIS-Refresh-Seconds"));
  const ttl = refresh > 0 ? Math.min(refresh * 1000, ARRIVAL_TTL_MS) : ARRIVAL_TTL_MS;
  const expiresAt = Math.min(fetchedAt, estimated) + ttl;
  if (headers.get("X-Stale") === "1" || headers.get("X-Cache") === "STALE" || now >= expiresAt) {
    return { status: "stale" as const };
  }
  if (!["0", "00", "4", "04"].includes(code)) throw new Error("Invalid arrival response");
  const payload = JSON.parse(text) as {
    response?: { msgBody?: { busArrivalList?: Array<Record<string, unknown>> | Record<string, unknown> } };
  };
  const empty = code === "4" || code === "04" || headers.get("X-Empty") === "1";
  const raw = empty ? [] : payload.response?.msgBody?.busArrivalList ?? [];
  const items = Array.isArray(raw) ? raw : [raw];
  const arrivals = items.slice(0, 8).map((item) => ({
    route_name: textOrNull(item.routeName),
    predict_min: textOrNull(item.predictTime1),
    remain_stops: textOrNull(item.locationNo1),
    station_name: textOrNull(item.stationNm1 ?? item.stationName),
  }));
  return { status: "ok" as const, arrivals, fetchedAt, expiresAt };
}

export async function getStationArrivals(stationId: string, host: string) {
  if (!/^\d{6,12}$/.test(stationId) || !liveAllowed(host) || !(await isRelayOsanStop(stationId))) {
    return emptyArrivals(stationId);
  }
  const result = await cached(`arrival:${stationId}`, ARRIVAL_TTL_MS, () => loadArrivals(stationId)).catch(() => null);
  if (!result) return emptyArrivals(stationId);
  if (result.status !== "ok") return emptyArrivals(stationId, result.status);
  // A local cache hit can outlive the relay's remaining refresh interval.
  if (Date.now() >= result.expiresAt) return emptyArrivals(stationId, "stale");
  return {
    station_id: stationId,
    status: result.status,
    arrivals: result.arrivals,
    checked_at: new Date(result.fetchedAt).toISOString(),
    live: true,
    source: "경기도 버스정보",
  };
}
