import { formatDateTime } from "@/lib/format";
import type { WeatherView } from "@/lib/live/openmeteo";
import { seoulDay } from "@/lib/service-day";

export type Dust = { time?:string; pm10?:number|null; pm2_5?:number|null };
const deg = (v:number | null) => v != null ? Math.round(v) + "°" : "";
const dust = (n?:number|null) => typeof n === "number" && Number.isFinite(n) && n >= 0 ? Math.round(n)+"㎍/㎥" : "";

export function airSummary(data?: Dust) {
  const age = data?.time ? Date.now() - Date.parse(data.time) : Infinity;
  if (!(age >= 0 && age < 3*3600_000)) return "";
  if (dust(data?.pm2_5)) return "초미세 " + dust(data?.pm2_5);
  if (dust(data?.pm10)) return "미세 " + dust(data?.pm10);
  return "";
}

export function WeatherPanel({weather,air}:{weather:WeatherView;air?:Dust}) {
  const official = weather.source === "kma";
  const source = official ? "기상청" : "Open-Meteo";
  const stamp = weather.observed_at;
  const time = stamp && Date.parse(/[Z+]|-\d\d:\d\d$/.test(stamp) ? stamp : stamp+"+09:00");
  const current = typeof time === "number" && Date.now()-time < 3*3600_000 && Date.now() >= time &&
    seoulDay(new Date(time)).date === seoulDay(new Date()).date && weather.source !== "snapshot";
  return <section className="weather-panel">
    <h2>오산 날씨</h2>
    <p className="small muted">{source}{weather.estimated ? " 추정" : " 제공"} · {stamp && formatDateTime(stamp)}{current ? " 기준" : " 이전 자료"}</p>
    <strong className="weather-primary">{deg(weather.temp_c)} {weather.label}</strong>
    <p>{[weather.apparent_c != null && "체감 "+deg(weather.apparent_c),weather.humidity!=null && "습도 "+weather.humidity+"%",
      weather.wind_ms!=null ? "바람 "+weather.wind_ms+"m/s" : weather.wind_kmh!=null && "바람 "+(weather.wind_kmh/3.6).toFixed(1)+"m/s"].filter(Boolean).join(" · ")}</p>
    {current && !!weather.days.length && <section>
      <h3>일별 예보</h3>
      {weather.days.map(d => <div className="forecast" key={d.name}><b>{d.name}</b>
        <span>{[deg(d.tmn),deg(d.tmx)].filter(Boolean).join(" ~ ")}</span>
        <span>{d.pop != null && "강수 "+d.pop+"%"}</span></div>)}
    </section>}
    {current && !!weather.hourly.length && <section>
      <h3>시간별 예보</h3>
      {weather.hourly.map(h => <div key={h.time} className="forecast">
        <b>{h.time}</b><span>{h.label} {deg(h.temp_c)}</span><span>{h.pop!=null && "강수 "+h.pop+"%"}</span>
      </div>)}
    </section>}
    {air && (dust(air.pm2_5) || dust(air.pm10)) && <section>
      <h3>미세먼지 추정 농도</h3>
      <dl className="detail-facts">
        {dust(air.pm2_5) && <div><dt>초미세먼지 PM2.5</dt><dd>{dust(air.pm2_5)}</dd></div>}
        {dust(air.pm10) && <div><dt>미세먼지 PM10</dt><dd>{dust(air.pm10)}</dd></div>}
      </dl>
      <p className="small muted">CAMS · Open-Meteo {air.time && " · "+formatDateTime(air.time)} 기준</p>
    </section>}
    <div className="visit-actions">
      <a href="https://www.weather.go.kr/" target="_blank" rel="noopener noreferrer">기상청 날씨누리 ↗</a>
      <a href="https://www.airkorea.or.kr/" target="_blank" rel="noopener noreferrer">에어코리아 측정값 ↗</a>
    </div>
  </section>;
}
