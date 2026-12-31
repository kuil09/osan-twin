export const GAUGE_CODE = "1101645";
export const GAUGE_NAME = "오산시(탑동대교)";
export const WATER_URL = "https://www.hrfco.go.kr/sumun/waterlevelList.do";
export const ALERT_URL = "https://www.hrfco.go.kr/flood/fldfctCurrentList.do";
export const WATER_INTERVAL = 600_000;
export type Reading = {
  gauge: {code: string; latitude: number | null; longitude: number | null};
  observedAt: string;
  currentLevel: number;
  stale: boolean;
};

// Direct HRFCO timestamps are compact KST. Require an explicit offset for ISO
// input, and reject impossible dates that Date.parse would silently roll over.
export function observation(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const s = value.replace(/^(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})$/, "$1-$2-$3T$4:$5:00+09:00");
  if (!/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|\+09:00)$/.test(s)) return null;
  const ms = Date.parse(s);
  if (!Number.isFinite(ms)) return null;
  const local = new Date(ms + (s.endsWith("Z") ? 0 : 9 * 3600000)).toISOString();
  return local.slice(0,16) === s.slice(0,16) ? s : null;
}

export function observationKst(ts: string) {
  return new Date(Date.parse(ts) + 9*3600000).toISOString().slice(0,16).replace("T"," ");
}

// Display policy only. The gauge is neither a forecast nor a flood alert.
export function waterAge(ts: string, now = Date.now()) {
  const observed = observation(ts);
  const age = observed ? now - Date.parse(observed) : NaN;
  if (!Number.isFinite(age) || age < 0 || age >= 6 * WATER_INTERVAL) return "expired";
  return age >= 2 * WATER_INTERVAL ? "old" : "recent";
}

export function validReading<T extends Reading>(data: T | null | undefined, now = Date.now()): T | null {
  if (data?.gauge?.code !== GAUGE_CODE || !Number.isFinite(data.currentLevel)) return null;
  const age = waterAge(data.observedAt, now);
  if (age === "expired") return null;
  return age === "old" && !data.stale ? {...data, stale:true} : data;
}
