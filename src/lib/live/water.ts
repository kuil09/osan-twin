import { cached } from "@/lib/live/cache";
import { dataProxyBase, proxyUrl } from "@/lib/live/proxy";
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
    latitude: number;
    longitude: number;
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

let lastGood: WaterLevel | null = null;

function num(value: unknown) {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim()) {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function normalize(payload: ProxyWater): WaterLevel {
  const level = num(payload.currentLevel);
  const lat = num(payload.gauge?.latitude);
  const lon = num(payload.gauge?.longitude);
  if (level == null) throw new Error("오산천 수위 값이 없습니다");
  if (!payload.observedAt || !Number.isFinite(Date.parse(payload.observedAt))) throw new Error("오산천 수위 관측 시각이 없습니다");
  const labels = payload.thresholds?.labels ?? {};
  return {
    stale: payload.stale === true,
    source: payload.source || "한강홍수통제소",
    gauge: {
      code: String(payload.gauge?.code ?? ""),
      name: String(payload.gauge?.name ?? "오산시(탑동대교)"),
      detailAddress: String(payload.gauge?.detailAddress ?? ""),
      latitude: lat ?? Number.NaN,
      longitude: lon ?? Number.NaN,
    },
    currentLevel: level,
    observedAt: payload.observedAt,
    flow: num(payload.flow),
    elevation: num(payload.elevation),
    units: {
      level: payload.units?.level || "m",
      flow: payload.units?.flow || "m³/s",
      elevation: payload.units?.elevation || "EL.m",
    },
    status: String(payload.status || "").trim() || "—",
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

async function fetchProxyWater() {
  const url = proxyUrl("/hrfco/waterlevel");
  if (!url) throw new Error("오산천 수위 연결이 없습니다");
  const attempts = 3;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return normalize(await fetchJson<ProxyWater>(url, 15000));
    } catch {
      console.warn("[hrfco_water] 수위 조회 실패", { attempt: attempt + 1, attempts });
    }
  }
  throw new Error("오산천 수위를 받지 못했습니다");
}

export async function getWaterLevel() {
  if (!dataProxyBase()) throw new Error("오산천 수위 연결이 없습니다");
  try {
    const value = await cached("hrfco-water", 10 * 60_000, fetchProxyWater);
    if (!value.stale) lastGood = value;
    return value;
  } catch (error) {
    if (lastGood) return { ...lastGood, stale: true };
    throw error;
  }
}

export function peekWaterLevel() {
  return lastGood;
}
