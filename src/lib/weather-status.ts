import type { WeatherView } from "./live/openmeteo";

export type Dust = { time?:string; pm10?:number|null; pm2_5?:number|null };

export function weatherTime(value?:string|null) {
  return value ? Date.parse(/Z$|[+-]\d\d:\d\d$/.test(value) ? value : value + "+09:00") : NaN;
}

const hour = 3600000;
const kstDate = (ms:number) => Math.floor((ms + 9*hour)/(24*hour));
const recent = (time:number, now:number) => now >= time && now-time < 3*hour;

export function isCurrentWeather(weather:WeatherView, now=Date.now()) {
  const observed = weatherTime(weather.observed_at);
  // Daily forecasts carry relative day names. Do not shift yesterday's "today" across midnight.
  return weather.source !== "snapshot" && recent(observed,now) && kstDate(observed) === kstDate(now);
}

export function todayWeatherLabel(weather:WeatherView, now=Date.now()) {
  return isCurrentWeather(weather, now) ? ["오산 날씨", weather.temp_c!=null && Math.round(weather.temp_c)+"°", weather.label].filter(Boolean).join(" · ") : "오산 날씨 · 최신 정보 확인하기";
}

export function weatherKind(weather:WeatherView, now=Date.now()) {
  if (!isCurrentWeather(weather,now)) return "clear";
  if (weather.label.includes("눈")) return "snow";
  if (/비|소나기|뇌우|빗방울/.test(weather.label)) return "rain";
  if (/흐|구름|안개/.test(weather.label)) return "cloud";
  return "clear";
}

export function airReadings(data?: Dust, now=Date.now()) {
  if (!recent(weatherTime(data?.time), now)) return [];
  const entries = [
    { label:"초미세먼지 PM2.5", short:"초미세", value:data?.pm2_5, high:36, veryHigh:76 },
    { label:"미세먼지 PM10", short:"미세", value:data?.pm10, high:81, veryHigh:151 },
  ];
  // Rank estimates for the small summary. These are not official AirKorea observations or warnings.
  return entries.flatMap(({label,short,value,high,veryHigh})=>{
    if (value == null || !Number.isFinite(value) || value < 0) return [];
    const n = Math.round(value);
    return [{ label, short, text:n+"㎍/㎥", priority:n>=veryHigh ? 2 : n>=high ? 1 : 0 }];
  }).sort((a,b)=>b.priority-a.priority);
}

export function airSummary(data?:Dust, now=Date.now()) {
  const first = airReadings(data,now)[0];
  return first ? first.short+" "+first.text : "";
}
