import { readDataJson, type LiveFile } from "@/lib/data";
import { weatherLabel } from "@/lib/labels";
import { cached } from "@/lib/live/cache";
import { getKmaWeather, kmaSkyCode, type KmaWeather } from "@/lib/live/kma";
import { fetchJson } from "@/lib/live/sanitize";

const OSAN_LAT = 37.1498;
const OSAN_LON = 127.0772;

type WeatherResponse = {
  daily?: {time?:string[];temperature_2m_min?:Array<number|null>;temperature_2m_max?:Array<number|null>;precipitation_probability_max?:Array<number|null>};
  current?: Record<string, number | string>;
  hourly?: {
    time?: string[];
    temperature_2m?: Array<number | null>;
    precipitation_probability?: Array<number | null>;
    precipitation?: Array<number | null>;
    weather_code?: Array<number | null>;
    wind_speed_10m?: Array<number | null>;
  };
};

type AirResponse = {
  current?: Record<string, number | string>;
};

function withKst(time: string | undefined) {
  if (!time) return time;
  return /Z$|[+-]\d\d:\d\d$/.test(time) ? time : `${time}+09:00`;
}

export type WeatherHour = {
  time: string;
  validAt?: string;
  temp_c: number | null;
  label: string;
  pop: number | null;
};

export type WeatherDay = {
  name: string;
  tmn: number | null;
  tmx: number | null;
  pop: number | null;
};

export type WeatherView = {
  source: "kma" | "openmeteo" | "snapshot";
  estimated: boolean;
  observed_at: string | null;
  temp_c: number | null;
  apparent_c: number | null;
  humidity: number | null;
  wind_ms: number | null;
  wind_kmh: number | null;
  rain_text: string;
  /** Current accumulation over the provider interval, not the next hour. */
  precipitation_mm?: number | null;
  precipitation_interval_s?: number | null;
  kma_pty?: number | null;
  label: string;
  sky_code: number | null;
  hourly: WeatherHour[];
  days: WeatherDay[];
};

export type LivePayload = {
  generated_at_kst: string;
  source_mode: "live" | "snapshot" | "mixed";
  fallback_reason?: string;
  weather: WeatherView;
  openmeteo: LiveFile["active_key_free"]["openmeteo"];
};

function nonnegative(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

function fromKma(kma: KmaWeather): WeatherView {
  return {
    source: "kma",
    estimated: false,
    observed_at: kma.observed_at,
    temp_c: kma.temp_c,
    apparent_c: null,
    humidity: kma.humidity,
    wind_ms: nonnegative(kma.wind_ms),
    wind_kmh: null,
    rain_text: kma.rain_text,
    precipitation_mm: nonnegative(kma.rain_mm),
    precipitation_interval_s: 3600,
    kma_pty: kma.pty,
    label: kma.label,
    sky_code: kmaSkyCode(kma.pty, kma.sky),
    hourly: kma.hourly,
    days: kma.days.map((day) => ({ name: day.name, tmn: day.tmn, tmx: day.tmx, pop: day.pop })),
  };
}

function fromOpenMeteo(
  current: Record<string, number | string>,
  hourly: LivePayload["openmeteo"]["weather_next_12h"],
  source: "openmeteo" | "snapshot",
): WeatherView {
  const code = typeof current.weather_code === "number" && Number.isFinite(current.weather_code)
    ? current.weather_code : null;
  return {
    source,
    estimated: true,
    observed_at: typeof current.time === "string" ? current.time : null,
    temp_c: current.temperature_2m != null && Number.isFinite(Number(current.temperature_2m)) ? Number(current.temperature_2m) : null,
    apparent_c: current.apparent_temperature != null && Number.isFinite(Number(current.apparent_temperature)) ? Number(current.apparent_temperature) : null,
    humidity: current.relative_humidity_2m != null && Number.isFinite(Number(current.relative_humidity_2m)) ? Number(current.relative_humidity_2m) : null,
    wind_ms: null,
    wind_kmh: nonnegative(current.wind_speed_10m),
    rain_text: nonnegative(current.precipitation) != null ? `${current.precipitation} mm` : "—",
    precipitation_mm: nonnegative(current.precipitation),
    precipitation_interval_s: nonnegative(current.interval),
    label: code == null ? "" : weatherLabel(code),
    sky_code: code,
    hourly: hourly.slice(0, 6).map((hour) => ({
      time: String(hour.time_kst ?? "").slice(11, 16),
      validAt: String(hour.time_kst ?? ""),
      temp_c: hour.temp_c == null ? null : Number(hour.temp_c),
      label: hour.weather_code == null ? "" : weatherLabel(Number(hour.weather_code)),
      pop: hour.precip_prob_pct == null ? null : Number(hour.precip_prob_pct),
    })),
    days: [],
  };
}

async function fetchWeather(): Promise<Pick<LivePayload["openmeteo"], "weather_current" | "weather_next_12h"> & {days: WeatherDay[]}> {
  const weatherUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${OSAN_LAT}&longitude=${OSAN_LON}` +
    "&current=temperature_2m,relative_humidity_2m,apparent_temperature,precipitation,weather_code,wind_speed_10m,wind_direction_10m" +
    "&hourly=temperature_2m,precipitation_probability,precipitation,weather_code,wind_speed_10m" +
    "&daily=temperature_2m_min,temperature_2m_max,precipitation_probability_max" +
    "&timezone=Asia%2FSeoul&forecast_days=2";
  // The parallel KMA batch gets 6.5s first. Keep the combined network
  // deadline at 15s, with 5s left for startup, parsing and delivery.
  const weather = await fetchJson<WeatherResponse>(weatherUrl, 8_500);

  const now = Date.now() + 9 * 3_600_000;
  const hour = new Date(now).toISOString().slice(0,13) + ":00";
  const end = new Date(now + 12 * 3_600_000).toISOString().slice(0,13) + ":00";
  const times = weather.hourly?.time ?? [];
  const next = [];
  for (let i = 0; i < times.length && next.length < 12; i += 1) {
    if (!/^\d{4}-\d\d-\d\dT([01]\d|2[0-3]):00$/.test(times[i]) || times[i] < hour || times[i] >= end) continue;
    next.push({
      time_kst: `${times[i]}+09:00`,
      temp_c: weather.hourly?.temperature_2m?.[i] ?? null,
      precip_prob_pct: weather.hourly?.precipitation_probability?.[i] ?? null,
      precip_mm: weather.hourly?.precipitation?.[i] ?? null,
      weather_code: weather.hourly?.weather_code?.[i] ?? null,
      wind_kmh: weather.hourly?.wind_speed_10m?.[i] ?? null,
    });
  }

  const current = { ...(weather.current ?? {}) };
  if (typeof current.time !== "string" || !Number.isFinite(current.temperature_2m)) throw new Error("Missing weather observation");
  if (typeof current.time === "string") current.time = withKst(current.time) ?? current.time;
  const dates = weather.daily?.time ?? [];
  const finite = (value?:number|null) => typeof value === "number" && Number.isFinite(value) ? value : null;
  const days = ["오늘","내일"].flatMap((name,offset) => {
    const date = new Date(now + offset * 86_400_000).toISOString().slice(0,10);
    const i = dates.indexOf(date);
    if (i < 0 || i !== dates.lastIndexOf(date)) return [];
    const tmn = finite(weather.daily?.temperature_2m_min?.[i]);
    const tmx = finite(weather.daily?.temperature_2m_max?.[i]);
    const chance = finite(weather.daily?.precipitation_probability_max?.[i]);
    const pop = chance != null && chance >= 0 && chance <= 100 ? chance : null;
    return tmn == null && tmx == null && pop == null ? [] : [{name,tmn,tmx,pop}];
  });
  return { weather_current: current, weather_next_12h: next, days };
}

async function fetchAir(): Promise<LivePayload["openmeteo"]["air_current"]> {
  const airUrl =
    `https://air-quality-api.open-meteo.com/v1/air-quality?latitude=${OSAN_LAT}&longitude=${OSAN_LON}` +
    "&current=pm10,pm2_5,ozone,nitrogen_dioxide,us_aqi&timezone=Asia%2FSeoul";
  const air = await fetchJson<AirResponse>(airUrl, 15000);
  const airCurrent = { ...(air.current ?? {}) };
  if (typeof airCurrent.time !== "string" || ![airCurrent.pm10,airCurrent.pm2_5].some(Number.isFinite)) throw new Error("Missing air observation");
  if (typeof airCurrent.time === "string") airCurrent.time = withKst(airCurrent.time) ?? airCurrent.time;
  return airCurrent;
}

export async function getSnapshotWeather(): Promise<LivePayload> {
  const snapshot = await readDataJson<LiveFile>("live.json");
  const base = snapshot.active_key_free.openmeteo;
  return {
    generated_at_kst: snapshot.generated_at_kst,
    source_mode: "snapshot",
    weather: fromOpenMeteo(base.weather_current, base.weather_next_12h, "snapshot"),
    openmeteo: base,
  };
}

export async function getLiveWeather(host = ""): Promise<LivePayload> {
  const snapshot = await readDataJson<LiveFile>("live.json");
  const base = snapshot.active_key_free.openmeteo;
  const notes: string[] = [];
  let weatherCurrent = base.weather_current;
  let next = base.weather_next_12h;
  let weatherLive = false;
  const airRequest = cached("openmeteo-air", 60 * 60 * 1000, fetchAir).catch(() => null);
  let weatherView: WeatherView | null = null;

  try {
    weatherView = fromKma(await getKmaWeather(host));
    // Never mix the bundled model sample into a live KMA observation.
    weatherCurrent = {};
    next = [];
    weatherLive = true;
  } catch {
    notes.push("기상 자료 없음");
  }

  if (!weatherView) {
    try {
      const weather = await cached("openmeteo-weather", 15 * 60 * 1000, fetchWeather);
      weatherCurrent = weather.weather_current;
      next = weather.weather_next_12h;
      weatherView = { ...fromOpenMeteo(weatherCurrent, next, "openmeteo"), days:weather.days };
      weatherLive = true;
    } catch {
      notes.push("기상 자료 없음");
    }
  }

  const air = await airRequest;
  const airLive = !!air;
  if (!air) notes.push("대기 값 없음");

  const source_mode = weatherLive && airLive ? "live" : weatherLive || airLive ? "mixed" : "snapshot";
  return {
    generated_at_kst: source_mode === "snapshot" ? snapshot.generated_at_kst : new Date().toISOString(),
    source_mode,
    fallback_reason: notes.length ? [...new Set(notes)].join(" · ") : undefined,
    weather: weatherView ?? fromOpenMeteo(weatherCurrent, next, "snapshot"),
    openmeteo: {
      ...base,
      weather_current: weatherCurrent,
      weather_next_12h: next,
      air_current: air ?? {},
    },
  };
}
