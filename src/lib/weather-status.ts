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
  return isCurrentWeather(weather,now) ? labelKind(weather.label) : "clear";
}

function labelKind(label = "") {
  if (label.includes("눈")) return "snow";
  if (/비|소나기|뇌우|빗방울/.test(label)) return "rain";
  if (/흐|구름|안개/.test(label)) return "cloud";
  return "clear";
}

export type MapWeather = {
  weather: "clear" | "cloud" | "rain" | "snow" | "sleet";
  weatherStrength: number;
  windMs: number;
};

// KMA hourly observations become available around :40. Model "current" has
// 15-minute resolution. Fade out sooner than the 3-hour forecast overview.
export function mapWeatherExpiresAt(view?: Pick<WeatherView,"observed_at" | "source">) {
  const stamp = weatherTime(view?.observed_at);
  if (!Number.isFinite(stamp) || (view?.source !== "kma" && view?.source !== "openmeteo")) return 0;
  const midnight = ((kstDate(stamp) + 1) * 24 - 9) * hour;
  // At 00:00–00:39 KST the current KMA base is still 23:00. This grace
  // applies only to map conditions, never to relative day forecasts or alerts.
  if (view.source === "kma") return Math.min(stamp + 2 * hour, midnight + 40 * 60_000);
  return Math.min(midnight, stamp + 45 * 60_000);
}

function mapKind(view: WeatherView): MapWeather["weather"] {
  if (view.source === "kma") {
    // kmaSkyCode uses 67 for mixed precipitation. WMO 67 means freezing rain.
    if (view.kma_pty === 2 || view.kma_pty === 6 ||
        (view.kma_pty == null && (view.sky_code === 67 || /진눈깨비|비.*눈|눈.*비/.test(view.label)))) return "sleet";
    if (view.kma_pty === 3 || view.kma_pty === 7) return "snow";
    if (view.kma_pty === 1 || view.kma_pty === 4 || view.kma_pty === 5) return "rain";
  }
  const code = view.sky_code;
  if (code != null) {
    if ([71,73,75,77,85,86].includes(code)) return "snow";
    if ([51,53,55,56,57,61,63,65,66,67,80,81,82,95,96,99].includes(code)) return "rain";
    if ([2,3,45,48].includes(code)) return "cloud";
    if (code === 0 || code === 1) return "clear";
  }
  return labelKind(view.label);
}

// Unitless rendering density, not a precipitation forecast or a warning
// threshold. Use only current PTY/WMO, never POP or accumulated rain alone.
export function mapWeatherProps(view?: WeatherView, now = Date.now()): MapWeather {
  if (!view || !recent(weatherTime(view.observed_at), now) || now >= mapWeatherExpiresAt(view)) {
    return {weather:"clear",weatherStrength:0,windMs:0};
  }
  const weather = mapKind(view);
  const wind = view.wind_ms ?? (view.wind_kmh != null ? view.wind_kmh / 3.6 : 0);
  const windMs = Number.isFinite(wind) && wind >= 0 ? wind : 0;
  let weatherStrength = .5;
  if (weather === "cloud") {
    weatherStrength = view.sky_code === 2 ? .4 : view.sky_code === 3 ? .85 : .65;
  } else if (weather !== "clear") {
    const amount = view.precipitation_mm;
    const seconds = view.precipitation_interval_s;
    if (amount != null && Number.isFinite(amount) && amount >= 0 &&
        seconds != null && seconds > 0 && Number.isFinite(seconds)) {
      weatherStrength = Math.min(1, .18 + .32 * Math.sqrt(amount * 3600 / seconds));
    } else if (view.kma_pty != null && [5,6,7].includes(view.kma_pty)) {
      weatherStrength = .18;
    }
  }
  return {weather,weatherStrength,windMs};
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

export function weatherOutlook(weather:WeatherView, now=Date.now()) {
  const current = isCurrentWeather(weather,now);
  const hourly = current ? weather.hourly.filter(h=>{
    const time = weatherTime(h.validAt);
    return time >= Math.floor(now/hour)*hour && time <= now+6*hour &&
      (h.label || h.temp_c!=null || h.pop!=null);
  }) : [];
  const day = (name:string) => current ? weather.days.find(d=>d.name===name) : undefined;
  const today = day("오늘");
  const tomorrow = day("내일");
  const hot = current && [weather.temp_c,weather.apparent_c,today?.tmx].some(value=>value!=null && value>=33);
  const snow = hourly.find(h=>h.label.includes("눈") && weatherTime(h.validAt)>now);
  const snowTime = snow && ((kstDate(weatherTime(snow.validAt))===kstDate(now)?"오늘 ":"내일 ")+snow.time);
  return {current,hourly,hot,tomorrow,snowTime};
}

export function weatherBrief(weather:WeatherView, air:Dust|undefined, night:boolean, now=Date.now()) {
  const {current,hot,tomorrow,snowTime} = weatherOutlook(weather,now);
  const provider = weather.source==="kma" ? "기상청" : "기온 추정";
  if (night) {
    const range = tomorrow?.tmn!=null && tomorrow.tmx!=null
      ? Math.round(tomorrow.tmn)+"~"+Math.round(tomorrow.tmx)+"°"
      : tomorrow?.tmx!=null ? "최고 "+Math.round(tomorrow.tmx)+"°"
      : tomorrow?.tmn!=null ? "최저 "+Math.round(tomorrow.tmn)+"°" : "";
    const summary = [range,tomorrow?.pop!=null && "강수 "+tomorrow.pop+"%"].filter(Boolean).join(" · ");
    const tip = snowTime?.startsWith("내일") ? "눈 예보" :
      tomorrow?.tmx!=null && tomorrow.tmx>=33 ? "무더위쉼터" : "";
    return {weatherSummary:"내일 "+(summary||"예보 보기"),source:tip || (summary ? provider : "날씨누리")};
  }
  const dust = airSummary(air,now);
  const tip = !current ? "" : weather.label.includes("눈") ? "빙판 주의" :
    snowTime ? "눈 예보" : hot ? "무더위쉼터" : "";
  const weatherSummary = current && [weather.temp_c!=null && Math.round(weather.temp_c)+"°",weather.label,tip].filter(Boolean).join(" · ");
  return {
    weatherSummary:weatherSummary || "오산 날씨 확인",
    source:dust ? dust+" 추정" : current ? provider : "날씨누리",
  };
}
