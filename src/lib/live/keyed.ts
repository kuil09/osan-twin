import { cached } from "@/lib/live/cache";
import { getKmaWeather } from "@/lib/live/kma";
import { getWaterLevel } from "@/lib/live/water";
import { airKoreaKey, gbisKey, hrfcoKey, itsKey, kmaKey, safeKoreaKey } from "@/lib/live/keys";
import { dataProxyBase, proxyUrl } from "@/lib/live/proxy";
import { fetchJson, fetchText, sanitizeError } from "@/lib/live/sanitize";
import { dataGoKrUrl } from "@/lib/live/service-key";

const OSAN_BBOX = { minX: 127.005, minY: 37.105, maxX: 127.125, maxY: 37.21 };
const KMA_NX = 62;
const KMA_NY = 118;

// collect_live.py에 적힌 거점 정류장 번호. 실시간 키 검증 전제이며, 응답이 없으면 도착 정보를 만들지 않습니다.
const GBIS_STATIONS = ["223000537", "223000126", "223000437", "223000345", "223000329"];

export type FeedState = {
  id: string;
  label: string;
  env_var: string;
  connected: boolean;
  status: "needs_key" | "active" | "error";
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
    cadence: "5분",
    signup: "https://www.its.go.kr/opendata/opendataList",
    ttl: 5 * 60_000,
  },
  {
    id: "kma_weather",
    label: "기상청 초단기실황",
    env: "KMA_APIHUB_KEY",
    cadence: "10~30분",
    signup: "https://apihub.kma.go.kr/",
    ttl: 15 * 60_000,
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
  {
    id: "safekorea_sms",
    label: "행정안전부 긴급재난문자",
    env: "SAFEKOREA_API_KEY",
    cadence: "5분",
    signup: "https://www.safetydata.go.kr/",
    ttl: 5 * 60_000,
  },
] as const;

function keyOf(name: string) {
  if (name === "GBIS_API_KEY") return gbisKey();
  if (name === "AIRKOREA_API_KEY") return airKoreaKey();
  if (name === "KMA_APIHUB_KEY") return kmaKey();
  if (name === "ITS_API_KEY") return itsKey();
  if (name === "HRFCO_API_KEY") return hrfcoKey();
  if (name === "SAFEKOREA_API_KEY") return safeKoreaKey();
  return (process.env[name] ?? "").trim();
}

function directKey(name: string) {
  if (dataProxyBase()) return "";
  return keyOf(name);
}

function textOrNull(value: unknown) {
  if (value == null) return null;
  const text = String(value).trim();
  return text ? text : null;
}

async function fetchGbis(apiKey: string) {
  const arrivals: Array<Record<string, string | null>> = [];
  const errors: string[] = [];
  for (const stationId of GBIS_STATIONS) {
    const url = dataProxyBase()
      ? proxyUrl("/gbis/arrival", { stationId })
      : apiKey
        ? dataGoKrUrl("https://apis.data.go.kr/6410000/busarrivalservice/v2/getBusArrivalListv2", apiKey, {
            stationId,
            format: "json",
          })
        : "";
    if (!url) throw new Error("버스 도착 응답이 없습니다");
    try {
      const text = await fetchText(url, 10000);
      if (text.trim().startsWith("{")) {
        const obj = JSON.parse(text) as {
          response?: { msgBody?: { busArrivalList?: Array<Record<string, unknown>> | Record<string, unknown> } };
        };
        const raw = obj.response?.msgBody?.busArrivalList ?? [];
        const items = Array.isArray(raw) ? raw : [raw];
        for (const item of items.slice(0, 8)) {
          arrivals.push({
            station_id: stationId,
            station_name: textOrNull(item.stationName ?? item.stationNm1),
            route_name: textOrNull(item.routeName),
            predict_min_1: textOrNull(item.predictTime1),
            remain_stops_1: textOrNull(item.locationNo1),
          });
        }
      }
    } catch (error) {
      errors.push(sanitizeError(error, apiKey));
    }
  }
  if (!arrivals.length) throw new Error(errors[0] || "버스 도착 응답이 없습니다");
  return { arrivals: arrivals.slice(0, 30) };
}

async function fetchIts() {
  const { getItsEvents, getItsTraffic, slowRoads } = await import("@/lib/live/its");
  const traffic = await getItsTraffic();
  const events = await getItsEvents();
  return {
    traffic_links: traffic ? slowRoads(traffic.items, 12) : [],
    incidents: events?.items.slice(0, 12) ?? [],
    fetched_at: traffic?.fetchedAt ?? null,
  };
}

async function fetchKma(apiKey: string) {
  const base = new Date(Date.now() - 60 * 60 * 1000);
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
  if (!Object.keys(observations).length) throw new Error("기상청 실황 항목이 없습니다");
  return { base_date: baseDate, base_time: baseTime, grid: { nx: KMA_NX, ny: KMA_NY }, observations };
}

function usableMeasure(value: unknown) {
  if (value == null) return false;
  const text = String(value).trim();
  return text !== "" && text !== "-";
}

function lastValidAirHour(items: Array<Record<string, unknown>>) {
  return items.find((item) => usableMeasure(item.pm10Value) || usableMeasure(item.pm25Value)) ?? null;
}

async function fetchAirKorea(apiKey: string) {
  const url = dataProxyBase()
    ? proxyUrl("/airkorea", { stationName: "오산동" })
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
  const latest = lastValidAirHour(items);
  if (!latest) throw new Error("에어코리아 측정값이 없습니다");
  return { station: "오산동", latest, data_time: latest.dataTime ?? null };
}

async function fetchHrfco(apiKey: string) {
  const encoded = encodeURIComponent(apiKey);
  const info = await fetchJson<{ content?: Array<Record<string, string>> }>(
    `https://api.hrfco.go.kr/${encoded}/waterlevel/info.json`,
    12000,
  );
  const stations = (info.content ?? []).filter((row) => {
    const blob = `${row.addr ?? ""} ${row.obsnm ?? ""} ${row.agcnm ?? ""}`;
    return blob.includes("오산시") && String(row.obsnm ?? "").includes("오산");
  });
  const levels = await fetchJson<{ content?: Array<Record<string, string>> }>(
    `https://api.hrfco.go.kr/${encoded}/waterlevel/list/10M.json`,
    12000,
  );
  const codes = new Set(stations.map((row) => String(row.wlobscd ?? "")));
  const gauges = (levels.content ?? [])
    .filter((row) => codes.has(String(row.wlobscd ?? "")))
    .map((row) => ({
      code: row.wlobscd,
      name: stations.find((station) => String(station.wlobscd) === String(row.wlobscd))?.obsnm ?? row.wlobscd,
      wl_m: row.wl,
      fw: row.fw,
      obs_time: row.ymdhm,
    }));
  if (!gauges.length) throw new Error("오산시 수위 관측값이 없습니다");
  return { gauges };
}

async function fetchSafeKorea(apiKey: string) {
  const url =
    "https://www.safetydata.go.kr/V2/api/DSSP-IF-00247?" +
    new URLSearchParams({
      serviceKey: apiKey,
      pageNo: "1",
      numOfRows: "30",
      returnType: "json",
    }).toString();
  const obj = await fetchJson<{ body?: Array<Record<string, string>> }>(url, 10000);
  const messages = (obj.body ?? [])
    .filter((item) => {
      const blob = `${item.RCPTN_RGN_NM ?? ""}${item.MSG_CN ?? ""}`;
      return ["오산", "경기도 전체", "경기 남부"].some((key) => blob.includes(key));
    })
    .slice(0, 15)
    .map((item) => ({
      id: item.SN,
      created_at: item.CRT_DT,
      region: item.RCPTN_RGN_NM,
      message: item.MSG_CN,
      step: item.EMRG_STEP_NM,
    }));
  return { messages };
}

async function loadFeed(id: (typeof SPECS)[number]["id"], apiKey: string) {
  if (id === "gbis_bus") return fetchGbis(apiKey);
  if (id === "its_traffic") return fetchIts();
  if (id === "kma_weather") return apiKey && !dataProxyBase() ? fetchKma(apiKey) : getKmaWeather();
  if (id === "airkorea") return fetchAirKorea(apiKey);
  if (id === "hrfco_water") return apiKey && !dataProxyBase() ? fetchHrfco(apiKey) : getWaterLevel();
  return fetchSafeKorea(apiKey);
}

export async function getKeyedFeeds(waterOnly = false): Promise<FeedState[]> {
  const out: FeedState[] = [];
  for (const spec of SPECS) {
    if (waterOnly && spec.id !== "hrfco_water") continue;
    const apiKey = directKey(spec.env);
    const proxied = (spec.id === "its_traffic" || spec.id === "airkorea" || spec.id === "kma_weather" || spec.id === "hrfco_water" || spec.id === "gbis_bus") && Boolean(dataProxyBase());
    // 재난문자는 중계 경로가 열리면 여기에 붙입니다.
    if (spec.id === "gbis_bus" || spec.id === "safekorea_sms" || (spec.id === "its_traffic" && !dataProxyBase()) || (!apiKey && !proxied)) {
      out.push({
        id: spec.id,
        label: spec.label,
        env_var: spec.env,
        connected: false,
        status: "needs_key",
        refresh_cadence: spec.cadence,
        signup_url: spec.signup,
        note: "연결되지 않음",
      });
      continue;
    }
    try {
      const data = await cached(`feed:${spec.id}`, spec.ttl, () => loadFeed(spec.id, apiKey));
      out.push({
        id: spec.id,
        label: spec.label,
        env_var: spec.env,
        connected: true,
        status: "active",
        refresh_cadence: spec.cadence,
        signup_url: spec.signup,
        data,
      });
    } catch (error) {
      out.push({
        id: spec.id,
        label: spec.label,
        env_var: spec.env,
        connected: true,
        status: "error",
        refresh_cadence: spec.cadence,
        signup_url: spec.signup,
        note: sanitizeError(error, apiKey),
      });
    }
  }
  return out;
}
