import { GAUGE_CODE, GAUGE_NAME, observation, waterAge, WATER_INTERVAL } from "./water-reading";
import { busProxyBase, proxyUrl } from "@/lib/live/proxy";
import { fetchJson } from "@/lib/live/sanitize";

export type WaterPoint = {
  observedAt: string;
  level: number | null;
  flow: number | null;
  elevation: number | null;
};

export type WaterLevel = {
  stale: boolean;
  source: string;
  gauge: {
    code: string;
    name: string;
    detailAddress: string;
    latitude: number | null;
    longitude: number | null;
  };
  currentLevel: number;
  observedAt: string;
  flow: number | null;
  elevation: number | null;
  units: { level: string; flow: string; elevation: string };
  status: string;
  thresholds: {
    attention: number | null;
    advisory: number | null;
    warning: number | null;
    serious: number | null;
    plannedFlood: number | null;
    unit: string;
    labels: Record<string, string>;
  };
  intervalMinutes: number | null;
  series: WaterPoint[];
  fetchedAt: string;
};

type ProxyWater = {
  stale?: boolean;
  source?: string;
  gauge?: {
    code?: string;
    name?: string;
    detailAddress?: string;
    latitude?: number;
    longitude?: number;
  };
  currentLevel?: number;
  observedAt?: string;
  flow?: number | null;
  elevation?: number | null;
  units?: { level?: string; flow?: string; elevation?: string };
  status?: string;
  thresholds?: {
    attention?: number | null;
    advisory?: number | null;
    warning?: number | null;
    serious?: number | null;
    plannedFlood?: number | null;
    unit?: string;
    labels?: Record<string, string>;
  };
  intervalMinutes?: number;
  series?: Array<{ observedAt?: string; level?: number | null; flow?: number | null; elevation?: number | null }>;
  fetchedAt?: string;
};


function num(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && /^-?\d+(?:\.\d+)?$/.test(value.trim())) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function normalize(payload: ProxyWater): WaterLevel {
  if (String(payload.gauge?.code) !== GAUGE_CODE || (payload.units?.level && payload.units.level !== "m")) {
    throw new Error("오산천 관측소 또는 단위가 다릅니다");
  }
  const level = num(payload.currentLevel);
  const lat = num(payload.gauge?.latitude);
  const lon = num(payload.gauge?.longitude);
  if (level == null) throw new Error("오산천 수위 값이 없습니다");
  const observedAt = observation(payload.observedAt);
  if (!observedAt || waterAge(observedAt)==="expired") throw new Error("최근 오산천 관측값이 없습니다");
  const labels = payload.thresholds?.labels ?? {};
  return {
    stale: payload.stale === true || waterAge(observedAt)==="old",
    source: "한강홍수통제소",
    gauge: {
      code: String(payload.gauge?.code ?? ""),
      name: GAUGE_NAME,
      detailAddress: String(payload.gauge?.detailAddress ?? ""),
      latitude: lat,
      longitude: lon,
    },
    currentLevel: level,
    observedAt,
    flow: num(payload.flow),
    elevation: num(payload.elevation),
    units: {
      level: payload.units?.level || "m",
      flow: payload.units?.flow || "m³/s",
      elevation: payload.units?.elevation || "EL.m",
    },
    // A relay threshold comparison is not an official warning.
    status: "",
    thresholds: {
      attention: num(payload.thresholds?.attention),
      advisory: num(payload.thresholds?.advisory),
      warning: num(payload.thresholds?.warning),
      serious: num(payload.thresholds?.serious),
      plannedFlood: num(payload.thresholds?.plannedFlood),
      unit: payload.thresholds?.unit || "m",
      labels: {
        attention: labels.attention || "관심",
        advisory: labels.advisory || "주의보",
        warning: labels.warning || "경보",
        serious: labels.serious || "심각",
        plannedFlood: labels.plannedFlood || "계획홍수위",
      },
    },
    intervalMinutes: num(payload.intervalMinutes),
    series: (payload.series ?? [])
      .filter((point) => point.observedAt)
      .map((point) => ({
        observedAt: String(point.observedAt),
        level: num(point.level),
        flow: num(point.flow),
        elevation: num(point.elevation),
      })),
    fetchedAt: payload.fetchedAt || new Date().toISOString(),
  };
}

type RawRow = Record<string, string>;
function degrees(value?: string) {
  const parts = value?.split("-").map(Number);
  return parts?.length === 3 && parts.every(Number.isFinite)
    ? parts[0] + parts[1]/60 + parts[2]/3600 : num(value);
}

export function directWater(levels: RawRow[], stations: RawRow[]) {
  const station = stations.find(row => String(row.wlobscd) === GAUGE_CODE);
  const matches = levels.filter(row => String(row.wlobscd) === GAUGE_CODE &&
    waterAge(row.ymdhm) !== "expired" && num(row.wl) !== null);
  const latest = matches.sort((a,b) => b.ymdhm.localeCompare(a.ymdhm))[0];
  if (!latest) throw new Error("탑동대교 최근 관측값이 없습니다");
  return normalize({
    gauge:{code:GAUGE_CODE, latitude:degrees(station?.lat) ?? undefined, longitude:degrees(station?.lon) ?? undefined},
    currentLevel:num(latest.wl)!, observedAt:latest.ymdhm, flow:num(latest.fw), elevation:num(latest.seawl),
    intervalMinutes: WATER_INTERVAL / 60_000,
  });
}

// Explicit settings win. Only a keyless production request may use the
// shared relay. The host is an allowlist input, never part of the URL.
export function waterRelayUrl(host: string, apiKey: string) {
  if (apiKey) return proxyUrl("/hrfco/waterlevel");
  const base = busProxyBase(host);
  return base ? base + "/hrfco/waterlevel" : "";
}

// feed:hrfco_water owns the ten-minute cache and request coalescing. The relay
// already retries upstream failures. Never multiply those attempts here.
export async function getWaterLevel(apiKey = "", host = "") {
  const started = Date.now();
  try {
    const url = waterRelayUrl(host, apiKey);
    if (url) return normalize(await fetchJson<ProxyWater>(url, 8000));
    if (!apiKey) throw new Error("오산천 수위 연결이 없습니다");
    const base = "https://api.hrfco.go.kr/" + encodeURIComponent(apiKey) + "/waterlevel/";
    const [levels, stations] = await Promise.all([
      fetchJson<{content?:RawRow[]}>(base + "list/10M.json", 8000),
      fetchJson<{content?:RawRow[]}>(base + "info.json", 5000).catch(()=>null),
    ]);
    return directWater(levels.content ?? [], stations?.content ?? []);
  } catch (error) {
    const timeout = error instanceof Error && ["AbortError","TimeoutError"].includes(error.name);
    console.warn("[hrfco_water]", { timeout, elapsedMs: Date.now()-started });
    throw new Error(timeout ? "오산천 수위 조회 시간 초과" : "최근 오산천 수위 조회 실패");
  }
}
