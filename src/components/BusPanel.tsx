"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { clayIcon } from "@/lib/clay-icons";
import { formatClock } from "@/lib/format";
import { DAY_MS, seoulDay } from "@/lib/service-day";
import type { StationRoute } from "@/lib/live/bus-schedule";
import type { useArrivals } from "@/lib/live/use-arrivals";
import "./bus-panel.css";

export type BusStop = {
  station_id: string;
  station_no?: string;
  name: string;
  dist_m: number;
  lat: number;
  lon: number;
  direction?: string;
  directionExamples?: { route_no: string; next_stop: string }[];
  routes: Array<{ id: string; route_no: string; is_village?: boolean }>;
};

// The route list belongs to this directed platform, not the previous
// selection or another nearby stop. Never request more than three routes.
export function platformRoutes(stop?: BusStop | null) {
  return [...new Set([...(stop?.routes ?? [])]
    .sort((a,b) => Number(!!b.is_village) - Number(!!a.is_village))
    .map(r => r.id))].slice(0, 3);
}

type Props = {
  data: ReturnType<typeof useArrivals>;
  initialDate?: string;
  stop?: BusStop | null;
  stops?: BusStop[];
  onSelect: (stop: BusStop) => void;
  pinControl?: ReactNode;
  home?: boolean;
  selectedNearby?: boolean;
};

function TimetableRow({ route }: { route: StationRoute }) {
  const { interval_min: min, interval_max: max, origin, first, last, destination, next_stop: next } = route;
  const airport = route.timetable_url?.includes("/airp");
  const group = airport ? "공항버스" : route.is_village ? "마을버스" : "";
  return (
    <li>
      <div className="bus-line">
        <strong>{group && <small>{group}</small>}{route.route_no}</strong>
        <b>{destination ? destination + " 방면" : next ? next + " 방향" : "경유 노선"}</b>
        {min && max ? <span>{min === max ? min : min + "–" + max}분 간격</span> : null}
      </div>
      {next && destination && next !== destination && <small>다음 정류장 · {next}</small>}
      {!first && !last && /학통/.test(route.route_no) &&
        <small>학교 일정에 따라 운행하는 등하교 노선이에요.</small>}
      {origin && (first || last) && (
        <div className="bus-departure">
          <span>{origin} 출발</span>
          {first && <span>{first===last ? "첫차·막차" : "첫차"} <b>{first}</b></span>}
          {last && last!==first && <span>막차 <b>{last}</b></span>}
        </div>
      )}
      {route.timetable_url && (
        <a href={route.timetable_url} target="_blank" rel="noopener noreferrer">
          {airport ? "공항버스" : "경기버스"} 운행표에서 {route.route_no}번 확인 ↗
        </a>
      )}
    </li>
  );
}

function useBusDates() {
  const [now,setNow] = useState(Date.now);
  const today = seoulDay(new Date(now));
  const tomorrow = seoulDay(new Date(now+DAY_MS));
  useEffect(() => {
    const tick = () => setNow(Date.now());
    const midnight = Date.parse(tomorrow.date+"T00:00:00+09:00");
    const timer = window.setTimeout(tick, Math.max(1,midnight-Date.now()+1));
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("pageshow", tick);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("pageshow", tick);
    };
  }, [tomorrow.date]);
  return {today,tomorrow};
}

function publicNumber(stop:BusStop) {
  return /^\d{5}$/.test(stop.station_no ?? "") ? stop.station_no : undefined;
}

function PlatformLabel({stop,current,home}:{stop:BusStop; current:boolean; home:boolean}) {
  const number=publicNumber(stop);
  const routes=[...new Set(stop.routes.map(route=>route.route_no))];
  const distance=Number.isFinite(stop.dist_m) && (home || !current)
    ? (home ? "집에서" : "선택한 곳에서")+" 직선 "+Math.round(stop.dist_m)+"m" : "";
  return <span className="bus-platform">
    <span className="bus-platform-name">
      <b>{stop.name}</b>
      {number && <span>정류장 {number}</span>}
    </span>
    <span className="bus-direction">
      {stop.direction ? "다음 정류장 · "+stop.direction+" 방향" : stop.directionExamples?.length ? "노선별 방향 · 다음 정류장" : "노선별 방향 확인"}
    </span>
    {!stop.direction && stop.directionExamples?.map(({route_no,next_stop})=>
      <small key={route_no+":"+next_stop}>{route_no}번 → {next_stop}</small>)}
    <small className="bus-platform-lines">
      {!!routes.length && <span>버스 {routes.slice(0,5).join(" · ")}{routes.length>5 && " 외 "+(routes.length-5)+"개"}</span>}
      {distance && <span>{distance}</span>}
    </small>
  </span>;
}

export function BusPanel({ data, stop, stops = [], onSelect, initialDate, pinControl, home=true, selectedNearby=true }: Props) {
  const results = useRef<HTMLDivElement>(null);
  const moreId = useId();
  const [choosing, setChoosing] = useState(false);
  const { today, tomorrow } = useBusDates();
  const [selected,setSelected] = useState(initialDate);
  const planning = selected === tomorrow.date;
  const date = planning ? tomorrow : today;
  const { arrivals, arrivalStatus, arrivalAt, timetableUrl } = data;
  // Use the actual service date, even if the relay is unavailable across midnight.
  const next = data.tomorrow?.date === date.date ? data.tomorrow : undefined;
  const sameDay = data.scheduleDate ? data.scheduleDate === date.date : !planning;
  const routes = next ? data.routes.map(route => {
    const change = next.changes.find(r=>r.id===route.id);
    return change ? {...route,...change} : route;
  }) : sameDay ? data.routes : [];
  const scheduleDay = next?.day ?? (sameDay ? data.scheduleDay : "");
  const scheduleAt = next?.collected ?? data.scheduleAt;
  if (!stop) return <h2>가까운 정류장을 찾고 있어요</h2>;
  const title=home && selectedNearby ? "집 근처 정류장" : "버스 정류장";
  // Same name and same routes can still mean two separate platforms.
  // Preserve the caller's proximity order within each group.
  const others=[...new Map(stops.filter(s=>s.station_id!==stop.station_id)
    .map(s=>[s.station_id,s])).values()];
  const sameName=(s:BusStop)=>s.name.replace(/\s/g,"")===stop.name.replace(/\s/g,"");
  const alternatives=others.sort((a,b)=>Number(sameName(b))-Number(sameName(a)));
  const [nearby,...more]=alternatives;
  const showResults=()=>{
    results.current?.focus({preventScroll:true});
    results.current?.scrollIntoView({block:"start"});
  };
  const choose=(s:BusStop)=>{
    setChoosing(false);
    onSelect(s);
    // The expanded list can be much taller than the bottom sheet.
    requestAnimationFrame(showResults);
  };
  const alternative=(s:BusStop)=><button key={s.station_id} type="button"
    data-station-id={s.station_id} aria-pressed={false} onClick={()=>choose(s)}>
    <PlatformLabel stop={s} current={false} home={home}/>
    <span className="bus-switch">{sameName(s) ? "같은 이름" : "다른 곳"}<b>선택 ›</b></span>
  </button>;

  return (
    <section className="bus-panel" aria-label={title} data-station-id={stop.station_id}>
      <div className="bus-panel-head">
        <h2><Image unoptimized className="sheet-icon" src={clayIcon("bus_stop")} alt="" width={30} height={30} />{title}</h2>
        {pinControl}
      </div>
      <div className="bus-dates" role="group" aria-label="버스 이용일">
        <button type="button" aria-pressed={!planning} onClick={() => setSelected(today.date)}>오늘 도착·운행표</button>
        <button type="button" aria-pressed={planning} onClick={() => setSelected(tomorrow.date)}>내일 운행표</button>
      </div>
      <div className="bus-picker" role="group" aria-label="탈 정류장 선택">
        <button type="button" aria-pressed={true} data-station-id={stop.station_id}
          onClick={showResults}>
          <PlatformLabel stop={stop} current home={home}/>
          <span className="bus-switch">선택됨<b>{planning ? "운행표" : "도착"} ↓</b></span>
        </button>
        {nearby && alternative(nearby)}
        {!!more.length && <>
          <button className="bus-platform-more" type="button" aria-expanded={choosing} aria-controls={moreId}
            onClick={()=>setChoosing(!choosing)}>
            {choosing ? "승강장 목록 접기 ↑" : "다른 승강장 "+more.length+"곳 더 보기 ↓"}
          </button>
          <div id={moreId} hidden={!choosing}>{choosing && more.map(alternative)}</div>
        </>}
      </div>
      <div ref={results} className="bus-results" tabIndex={-1} role="region"
        aria-label={[stop.name,publicNumber(stop),planning ? "내일 운행표" : "오늘 도착과 운행표"].filter(Boolean).join(" ")}>
        <div className="bus-meta">
          <b>{stop.name} {publicNumber(stop)}</b>
          <a href={`https://map.kakao.com/link/to/${encodeURIComponent(stop.name)},${stop.lat},${stop.lon}`} target="_blank" rel="noopener noreferrer">정류장 길찾기 ↗</a>
        </div>
        {!planning && <div aria-live="polite">
          {arrivals.length > 0 ? (
            <div className="bus-eta">
              <div className="bus-meta"><b>이 정류장 도착 예정</b><span>경기버스 {formatClock(arrivalAt)} 기준</span></div>
              {arrivals.map((a, i) => (
                <div className="bus-line" key={i}>
                  <strong>{a.route_name}</strong>
                  <span>{a.destination && a.destination + " 방면"}
                    {a.vehicle_type && <small className="bus-vehicle">{a.vehicle_type}</small>}
                    {a.next_stop && <small>다음 정류장 · {a.next_stop}</small>}
                    {Number(a.remain_stops) > 0 && <small>{a.remain_stops}정류장 전</small>}
                  </span>
                  <b>{Number(a.predict_min) <= 1 ? "곧 도착" : a.predict_min + "분 후"}</b>
                </div>
              ))}
            </div>
          ) : <>
            {arrivalStatus === "loading" ? <p>도착 시간을 조회하고 있어요.</p> :
              <p>{arrivalStatus === "ok" ? "지금은 도착 예측이 없어요." :
                "도착 시간을 불러오지 못했어요."} 경기버스에서 ‘{publicNumber(stop) || stop.name}’ 검색 후 {stop.direction ? stop.direction + " 방향" : "승차 방향"}을 확인하세요.</p>}
            <a className="bus-check" href={timetableUrl} target="_blank" rel="noopener noreferrer">경기버스에서 도착 시간 보기 ↗</a>
          </>}
        </div>}

        <h3 aria-live="polite">{date.month}월 {date.dayOfMonth}일({date.name}) {date.holiday} {scheduleDay} · 경유 노선 {routes.length || stop.routes.length}개</h3>
        {routes.length ? (
          <>
            <small>첫차와 막차는 기점이나 회차지에서 출발하는 시각이에요. 이 정류장의 도착 시각과 다를 수 있어요.</small>
            <ul>{routes.map(r => <TimetableRow key={r.id} route={r} />)}</ul>
            <div className="bus-meta">
              <span>경기버스정보 · {scheduleAt?.slice(0, 10)} 수집</span>
              {(planning || arrivals.length > 0) && <a href={timetableUrl} target="_blank" rel="noopener noreferrer">노선 검색 ↗</a>}
            </div>
          </>
        ) : <>
          <p>{stop.routes.map(r => r.route_no).join(" · ")}</p>
          <p>{arrivalStatus === "loading" ? "운행표를 불러오고 있어요." : "경기버스에서 노선 번호와 이용할 요일을 확인하세요."}</p>
          {planning && <a className="bus-check" href={timetableUrl} target="_blank" rel="noopener noreferrer">경기버스 노선 검색 ↗</a>}
        </>}
      </div>
    </section>
  );
}
