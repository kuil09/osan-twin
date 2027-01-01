import { formatDateTime } from "@/lib/format";
import type { WeatherView } from "@/lib/live/openmeteo";
import { airReadings, weatherOutlook, weatherKind, weatherTime, type Dust } from "@/lib/weather-status";
import { WATER_URL } from "@/lib/live/water-reading";

export { airSummary, type Dust } from "@/lib/weather-status";
const deg = (v:number | null) => v != null ? Math.round(v) + "°" : "";
const stamp = (value?:string|null) => {
  const ms = weatherTime(value);
  return Number.isFinite(ms) ? formatDateTime(new Date(ms).toISOString()) : "";
};

export function WeatherPanel({weather,air,tomorrow=false,closeButton}:{closeButton?:React.ReactNode;weather:WeatherView;air?:Dust;tomorrow?:boolean}) {
  const now = Date.now();
  const {current,hourly,hot,snowTime,tomorrow:nextDay} = weatherOutlook(weather,now);
  const source = weather.source === "kma" ? "기상청" : "Open-Meteo 추정";
  const kind = weatherKind(weather,now);
  const readings = airReadings(air,now);
  const tomorrowHot = tomorrow && nextDay?.tmx!=null && nextDay.tmx>=33;
  const showShelter = hot || tomorrowHot;
  const daily = current ? weather.days.filter(d=>d.tmn!=null || d.tmx!=null || d.pop!=null) : [];
  const outlook = tomorrow && daily.find(day=>day.name==="내일");
  const days = daily.filter(day=>day!==outlook);
  const tomorrowKst = new Date(now + (24+9)*3_600_000);
  const wind=weather.wind_ms ?? (weather.wind_kmh!=null ? (weather.wind_kmh/3.6).toFixed(1) : undefined);
  const title=<h2>{tomorrow ? "내일 오산 날씨" : "오산 날씨"}</h2>;
  return <section className="weather-panel">
    {closeButton ? <div className="panel-actions">{title}{closeButton}</div> : title}
    {tomorrow && <>
      <p className="small muted">{tomorrowKst.getUTCMonth()+1}월 {tomorrowKst.getUTCDate()}일 예보</p>
      {outlook ? <strong className="weather-primary">
        {[outlook.tmn!=null && "최저 "+deg(outlook.tmn),outlook.tmx!=null && "최고 "+deg(outlook.tmx),
          outlook.pop!=null && "강수 "+outlook.pop+"%"].filter(Boolean).join(" · ")}
      </strong> : <p>내일 예보는 기상청 날씨누리에서 오산시를 선택해 확인하세요.</p>}
    </>}
    {current ? <section className="weather-now" aria-label="현재 오산 날씨">
      {tomorrow && <h3>지금 오산은</h3>}
      {(weather.temp_c!=null || weather.label) && <strong className={tomorrow ? undefined : "weather-primary"}>{deg(weather.temp_c)} {weather.label}</strong>}
      <dl>
        {weather.apparent_c!=null && <div><dt>체감</dt><dd>{deg(weather.apparent_c)}</dd></div>}
        {weather.humidity!=null && <div><dt>습도</dt><dd>{weather.humidity}%</dd></div>}
        {wind!=null && <div><dt>바람</dt><dd>{wind}m/s</dd></div>}
      </dl>
      <small>{source} · {stamp(weather.observed_at)} 기준</small>
    </section> : !tomorrow && <p>현재 오산 날씨를 확인할 수 없어요. 기상청 날씨누리에서 오산시를 검색하세요.</p>}
    <p className="small muted">오산시 대표 지점 · 동별 날씨와 다를 수 있어요.</p>
    {(kind==="snow" || snowTime) && <p>{kind!=="snow" && snowTime+"에 눈 예보가 있어요. "}눈이 내릴 때는 빙판길에 주의하세요. 출발 전 기상청에서 경기 남부 대설특보를 확인하세요.</p>}
    {kind==="rain" && <p>오산천 주변을 지날 예정이라면 한강홍수통제소에서 안성천의 탑동대교를 검색하세요. 수위만으로 통행 가능 여부를 판단할 수 없어요.</p>}
    {showShelter && <p>{tomorrowHot ? "내일 최고기온이 33°C 이상으로 예상돼요. " : "오늘 기온·체감온도 또는 예상 최고기온이 33°C 이상이에요. "}더위를 피할 곳이 필요하면 국민안전24에서 경기도와 오산시를 고르고 ‘현 지도에서 검색’을 누르세요. 방문 전 개방시간을 확인하세요.</p>}
    <div className="visit-actions">
      <a href="https://www.weather.go.kr/" target="_blank" rel="noopener noreferrer">기상청 날씨누리 ↗</a>
      {(kind==="snow" || snowTime || kind==="rain" || showShelter) && <a href="https://www.weather.go.kr/w/wnuri-fct/weather/warning.do" target="_blank" rel="noopener noreferrer">기상특보 확인 ↗</a>}
      {kind==="rain" && <a href={WATER_URL} target="_blank" rel="noopener noreferrer">오산천 수위 조회 ↗</a>}
      {showShelter && <a href="https://www.safekorea.go.kr/safekorea-kor/flsm/flsm/facilitiesSafteyMap.do?menuSn=2&title=무더위쉼터" target="_blank" rel="noopener noreferrer">무더위쉼터 찾기 ↗</a>}
    </div>
    <section>
      <h3>미세먼지 추정 농도</h3>
      {readings.length ? <>
        <dl className="detail-facts">
          {readings.map(r=><div key={r.label}><dt>{r.label}</dt><dd>{r.text}</dd></div>)}
        </dl>
        <p className="small muted">CAMS · Open-Meteo · {stamp(air?.time)} 기준</p>
        {readings[0].priority>0 && <p>{readings[0].short}먼지 추정 농도가 높아요. 외출 전 에어코리아에서 오산시 측정소 값을 확인하세요.</p>}
      </> : <p>최근 대기 자료를 받지 못했어요. 에어코리아에서 오산시를 검색하세요.</p>}
      <div className="visit-actions">
        <a href="https://www.airkorea.or.kr/web/" target="_blank" rel="noopener noreferrer">에어코리아 측정값 ↗</a>
      </div>
    </section>
    {!!days.length && <section>
      <h3>일별 예보</h3>
      {days.map(d => <div className="forecast" key={d.name}><b>{d.name}</b>
        <span>{d.tmn!=null && d.tmx!=null ? deg(d.tmn)+" ~ "+deg(d.tmx) :
          d.tmn!=null ? "최저 "+deg(d.tmn) : d.tmx!=null ? "최고 "+deg(d.tmx) : ""}</span>
        <span>{d.pop != null && "강수 "+d.pop+"%"}</span></div>)}
    </section>}
    {!!hourly.length && <section>
      <h3>시간별 예보</h3>
      {hourly.map(h => <div key={h.time} className="forecast">
        <b>{h.time}</b><span>{h.label} {deg(h.temp_c)}</span><span>{h.pop!=null && "강수 "+h.pop+"%"}</span>
      </div>)}
    </section>}
    {!tomorrow && current && !days.length && !hourly.length && <p>예보를 받지 못했어요. 기상청 날씨누리에서 오산시를 검색하세요.</p>}
  </section>;
}
