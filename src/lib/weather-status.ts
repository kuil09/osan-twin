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
