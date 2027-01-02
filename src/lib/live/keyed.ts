import { airStamp, currentAir, latestAirReading } from "@/lib/live/air-hour";
import { mapWeatherExpiresAt, weatherTime } from "@/lib/weather-status";
import { cached } from "@/lib/live/cache";
import { getKmaWeather, nextKmaIssue } from "@/lib/live/kma";
import { getWaterLevel, waterRelayUrl, waterCacheTtl } from "@/lib/live/water";
import { airKoreaKey, hrfcoKey, kmaKey } from "@/lib/live/keys";
import { arrivalsEnabled, busProxyBase, dataProxyBase, relayConfigured } from "@/lib/live/proxy";
import { fetchJson, sanitizeError } from "@/lib/live/sanitize";
import { itsExpiresAt } from "@/lib/live/traffic-time";

const KMA_NX = 62;
const KMA_NY = 118;

export type FeedState = {
  id: string;
  label: string;
  env_var: string;
  connected: boolean;
  status: "needs_key" | "active" | "error" | "partial" | "on_demand" | "disabled";
  refresh_cadence: string;
  signup_url: string;
  note?: string;
  data?: unknown;
};

const SPECS = [
  {
    id: "gbis_bus",
    label: "경기도 버스 도착정보",
    env: "GBIS_API_KEY",
    cadence: "30~60초",
    signup: "https://www.data.go.kr/data/15080346/openapi.do",
    ttl: 45_000,
  },
  {
    id: "its_traffic",
    label: "국가교통정보센터 소통·돌발",
    env: "ITS_API_KEY",
    cadence: "10분 이내 관측",
    signup: "https://www.its.go.kr/opendata/opendataList",
    ttl: 0, // Recheck individual samples after the shared ITS cache.
  },
  {
    id: "kma_weather",
    label: "기상청 초단기실황",
    env: "KMA_APIHUB_KEY",
    cadence: "10~30분",
    signup: "https://apihub.kma.go.kr/",
    ttl: 10 * 60_000,
  },
  {
    id: "airkorea",
    label: "에어코리아 오산동 측정소",
    env: "AIRKOREA_API_KEY",
    cadence: "10분",
    signup: "https://www.data.go.kr/data/15073861/openapi.do",
    ttl: 10 * 60_000,
  },
  {
    id: "hrfco_water",
    label: "오산천 수위",
    env: "HRFCO_API_KEY",
    cadence: "10분",
    signup: "https://www.hrfco.go.kr/web/openapiPage/openApi.do",
    ttl: 10 * 60_000,
  },
] as const;

function keyOf(name: string) {
  if (name === "AIRKOREA_API_KEY") return airKoreaKey();
  if (name === "KMA_APIHUB_KEY") return kmaKey();
  if (name === "HRFCO_API_KEY") return hrfcoKey();
  return "";
}

function directKey(name: string) {
  if (dataProxyBase()) return "";
  return keyOf(name);
}

async function fetchIts(host: string) {
  const { getItsEvents, getItsTraffic, slowRoads } = await import("@/lib/live/its");
  const [traffic, events] = await Promise.all([
    getItsTraffic(host).catch(() => null),
    getItsEvents(host).catch(() => null),
  ]);
  return {
    traffic_links: traffic ? slowRoads(traffic.items, 12) : [],
    incidents: events?.items.slice(0, 12) ?? [],
    fetched_at: traffic && !traffic.stale && traffic.items.length ? traffic.fetchedAt : null,
    incidents_fetched_at: events && !events.stale && !events.unavailable ? events.fetchedAt : null,
    retrying: Boolean(traffic?.refreshFailed || events?.refreshFailed),
  };
}

// A concurrent request or another feed may have delayed serialization.
// An empty slow-road list or a confirmed zero-incident check is valid.
function currentIts(feed: FeedState): FeedState {
  if (feed.id !== "its_traffic" || feed.status !== "active") return feed;
  const data = feed.data as Awaited<ReturnType<typeof fetchIts>>;
  const now = Date.now();
  const roads = itsExpiresAt(data.fetched_at, now) > now;
  const events = itsExpiresAt(data.incidents_fetched_at, now) > now;
  if (!roads && !events) return { ...feed, status: "error", data: undefined, note: "최근 10분 이내 소통·돌발 자료를 받지 못했습니다." };
  return {
    ...feed,
    status: roads && events && !data.retrying ? "active" : "partial",
    note: !roads ? "최근 10분 이내 도로 소통 자료를 받지 못했습니다." :
      !events ? "최근 10분 이내 돌발 상황 자료를 받지 못했습니다." :
      data.retrying ? "갱신이 늦어져 최근 10분 이내의 이전 관측을 표시합니다." : undefined,
    data: {
      traffic_links: roads ? data.traffic_links : [],
      incidents: events ? data.incidents : [],
      fetched_at: roads ? data.fetched_at : null,
      incidents_fetched_at: events ? data.incidents_fetched_at : null,
      traffic_available: roads, incidents_available: events,
    },
  };
}

async function fetchKma(apiKey: string) {
  const base = new Date(Date.now() - 40 * 60_000);
  const kst = new Date(base.getTime() + 9 * 60 * 60 * 1000);
  const baseDate = `${kst.getUTCFullYear()}${String(kst.getUTCMonth() + 1).padStart(2, "0")}${String(kst.getUTCDate()).padStart(2, "0")}`;
  const baseTime = `${String(kst.getUTCHours()).padStart(2, "0")}00`;
  const url =
    "https://apihub.kma.go.kr/api/typ02/openApi/VilageFcstInfoService_2.0/getUltraSrtNcst?" +
    new URLSearchParams({
      authKey: apiKey,
      pageNo: "1",
      numOfRows: "30",
      dataType: "JSON",
      base_date: baseDate,
      base_time: baseTime,
      nx: String(KMA_NX),
      ny: String(KMA_NY),
    }).toString();
  const obj = await fetchJson<{
    response?: { body?: { items?: { item?: Array<{ category?: string; obsrValue?: string }> } } };
  }>(url, 10000);
  const items = obj.response?.body?.items?.item ?? [];
  const observations = Object.fromEntries(items.map((item) => [item.category ?? "", item.obsrValue ?? ""]));
  if (!String(observations.T1H ?? "").trim() || !Number.isFinite(Number(observations.T1H))) throw new Error("기상청 실황 항목이 없습니다");
  const observed_at=base.toISOString().slice(0,13)+":00:00.000Z";
  return { observed_at, base_date: baseDate, base_time: baseTime, grid: { nx: KMA_NX, ny: KMA_NY }, observations };
}

// A successful read can still be older than the weather on the map.
// Check again after the slowest parallel feed and on every cache hit.
function currentFeed(feed:FeedState):FeedState {
  if (feed.status!=="active") return feed;
  if (feed.id==="kma_weather") {
    const {observed_at} = feed.data as {observed_at?:string};
    const now=Date.now();
    if (!observed_at || !(weatherTime(observed_at)<=now && now<mapWeatherExpiresAt({source:"kma",observed_at}))) {
      return {...feed,status:"error",data:undefined,note:"최근 기상청 실황이 없습니다."};
    }
  }
  if (feed.id==="airkorea" && !currentAir(airStamp((feed.data as {data_time?:string}).data_time))) {
    return {...feed,status:"error",data:undefined,note:"최근 3시간 이내 오산동 미세먼지 측정값이 없습니다."};
  }
  return currentIts(feed);
}

async function fetchAirKorea(apiKey: string, host: string) {
  const base = host ? busProxyBase(host) : dataProxyBase();
  const url = base
    ? `${base}/airkorea?${new URLSearchParams({ stationName: "오산동" })}`
    : apiKey
      ? "https://apis.data.go.kr/B552584/ArpltnInforInqireSvc/getMsrstnAcctoRltmMesureDnsty?" +
        new URLSearchParams({
          serviceKey: apiKey,
          returnType: "json",
          numOfRows: "24",
          pageNo: "1",
          stationName: "오산동",
          dataTerm: "DAILY",
          ver: "1.3",
        }).toString()
      : "";
  if (!url) throw new Error("에어코리아 측정값이 없습니다");
  const obj = await fetchJson<{ response?: { body?: { items?: Array<Record<string, unknown>> } } }>(url, 10000);
  const items = obj.response?.body?.items ?? [];
  const latest = latestAirReading(items)?.row;
  if (!latest) throw new Error("에어코리아 측정값이 없습니다");
  return { station: "오산동", latest, data_time: latest.dataTime ?? null };
}

async function loadFeed(id: (typeof SPECS)[number]["id"], apiKey: string, host: string) {
  if (id === "its_traffic") return fetchIts(host);
  if (id === "kma_weather") return apiKey && !dataProxyBase() ? fetchKma(apiKey) : getKmaWeather(host);
  if (id === "airkorea") return fetchAirKorea(apiKey, host);
  if (id === "hrfco_water") return getWaterLevel(apiKey, host);
  throw new Error("지원하지 않는 자료입니다");
}

export async function getKeyedFeeds(waterOnly = false, host = ""): Promise<FeedState[]> {
  // Preserve the declared order. No inter-provider dependencies: a slow
  // incident check must not postpone KMA, AirKorea or the river gauge.
  const specs = SPECS.filter(spec => !waterOnly || spec.id === "hrfco_water");
  const out = await Promise.all(specs.map(async (spec):Promise<FeedState> => {
    // GBIS arrivals belong to a chosen platform. Never spend quota on
    // unrelated stops or claim a successful observation in this directory.
    if (spec.id === "gbis_bus") {
      const enabled = arrivalsEnabled(host);
      const connected = enabled && relayConfigured(busProxyBase(host));
      return {
        id: spec.id, label: spec.label, env_var: spec.env, refresh_cadence: spec.cadence,
        signup_url: spec.signup, connected,
        status: !enabled ? "disabled" : connected ? "on_demand" : "needs_key",
        note: !enabled ? "버스 도착 조회가 꺼져 있습니다." : connected ?
          "정류장을 선택하면 해당 정류장 도착 정보를 조회합니다." : "버스 도착 정보를 연결하지 못했습니다.",
      };
    }
    const apiKey = directKey(spec.env);
    const proxied = spec.id === "hrfco_water"
      ? Boolean(waterRelayUrl(host, apiKey))
      : host
        ? Boolean(busProxyBase(host))
        : Boolean(dataProxyBase());
    // Emergency messages use the dedicated, opt-in /api/safety route only.
    if ((spec.id === "its_traffic" && !relayConfigured(busProxyBase(host))) || (!apiKey && !proxied)) {
      return {
        id: spec.id,
        label: spec.label,
        env_var: spec.env,
        connected: false,
        status: "needs_key",
        refresh_cadence: spec.cadence,
        signup_url: spec.signup,
        note: "연결되지 않음",
      };
    }
    try {
      const ttl = spec.id === "hrfco_water" && proxied ? waterCacheTtl(spec.ttl) : spec.ttl;
      // getKmaWeather already caches each forecast and observation separately.
      // Wrapping that blend in another TTL used to hide the next issue.
      const weather = spec.id==="kma_weather";
      const data = await cached(`feed:${spec.id}`, weather && !apiKey ? 0 : ttl,
        () => loadFeed(spec.id, apiKey, host), weather && apiKey ? nextKmaIssue("ncst") : undefined);
      return {
        id: spec.id,
        label: spec.label,
        env_var: spec.env,
        connected: true,
        status: "active",
        refresh_cadence: spec.cadence,
        signup_url: spec.signup,
        data,
      };
    } catch (error) {
      return {
        id: spec.id,
        label: spec.label,
        env_var: spec.env,
        connected: true,
        status: "error",
        refresh_cadence: spec.cadence,
        signup_url: spec.signup,
        note: sanitizeError(error, apiKey),
      };
    }
  }));
  return out.map(currentFeed);
}
