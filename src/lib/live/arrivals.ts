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

export async function getStationArrivals(stationId: string, host: string) {
  if (!/^\d{6,12}$/.test(stationId)) return { station_id: stationId, arrivals: [] as ArrivalItem[], checked_at: null, live: false };
  if (!(await isRelayOsanStop(stationId))) return { station_id: stationId, arrivals: [] as ArrivalItem[], checked_at: null, live: false };
  if (!liveAllowed(host)) {
    return { station_id: stationId, arrivals: [] as ArrivalItem[], checked_at: null, live: false };
  }
  return cached(`arrival:${stationId}`, 120_000, async () => {
    const url = proxyUrl("/gbis/arrival", { stationId });
    const response = await fetchGatewayText(url, 10000);
    const code = gatewayCode(response.text);
    if (!response.ok || (code && code !== "0" && code !== "4")) {
      throw new Error(code || `HTTP ${response.status}`);
    }
    const payload = JSON.parse(response.text) as {
      response?: { msgBody?: { busArrivalList?: Array<Record<string, unknown>> | Record<string, unknown> } };
    };
    const raw = payload.response?.msgBody?.busArrivalList ?? [];
    const items = Array.isArray(raw) ? raw : [raw];
    const arrivals = items.slice(0, 8).map((item) => ({
      route_name: textOrNull(item.routeName),
      predict_min: textOrNull(item.predictTime1),
      remain_stops: textOrNull(item.locationNo1),
      station_name: textOrNull(item.stationNm1 ?? item.stationName),
    }));
    return {
      station_id: stationId,
      arrivals,
      checked_at: new Date().toISOString(),
      live: true,
      source: "경기도 버스정보",
    };
  });
}
