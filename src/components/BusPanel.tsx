"use client";

import Image from "next/image";
import { useRef, useState } from "react";
import { clayIcon } from "@/lib/clay-icons";
import { formatClock } from "@/lib/format";
import type { StationRoute } from "@/lib/live/bus-schedule";
import type { useArrivals } from "@/lib/live/use-arrivals";
import "./bus-panel.css";

export type BusStop = {
  station_id: string;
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
  stop?: BusStop | null;
  stops?: BusStop[];
  onSelect: (stop: BusStop) => void;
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
      {!first && !last && <small>{/학통/.test(route.route_no)
        ? "등하교 노선은 학교 일정에 따라 운행 여부를 확인하세요."
        : "이 방향의 출발 시각을 확인하지 못했어요."}</small>}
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

export function BusPanel({ data, stop, stops = [], onSelect }: Props) {
  const trigger = useRef<HTMLButtonElement>(null);
  const [choosing, setChoosing] = useState(false);
  const { arrivals, arrivalStatus, arrivalAt, routes, scheduleDay, scheduleAt, timetableUrl } = data;
  if (!stop) return <h2>가까운 정류장을 찾고 있어요</h2>;
  const stationName = (s: BusStop) => (
    <span>
      <b>{s.name}</b>
      <small>{s.direction ? s.direction + " 방향" : "노선별 방향 확인"} · 직선 {s.dist_m}m</small>
      {s.directionExamples?.map(({route_no, next_stop}) =>
        <small key={route_no}>{route_no}번 → {next_stop}</small>)}
    </span>
  );

  return (
    <section className="bus-panel" aria-label="우리 집 주변 버스">
      <h2><Image unoptimized className="sheet-icon" src={clayIcon("bus_stop")} alt="" width={30} height={30} />집 앞 버스</h2>
      {stops.length > 1 ? (
        <div className="bus-picker">
          <button ref={trigger} type="button" aria-expanded={choosing} onClick={() => setChoosing(!choosing)}>
            {stationName(stop)}
            <strong>{choosing ? "접기" : "정류장 변경"}</strong>
          </button>
          {choosing && stops.map(s => (
            <button key={s.station_id} type="button" aria-pressed={s.station_id === stop.station_id}
              onClick={() => {
                trigger.current?.focus();
                setChoosing(false);
                onSelect(s);
              }}>
              {stationName(s)}
              <small>{s.station_id === stop.station_id ? "선택됨" : s.station_id}</small>
            </button>
          ))}
        </div>
      ) : stationName(stop)}
      <div className="bus-meta">
        <span>정류장 ID {stop.station_id}</span>
        <a href={`https://map.kakao.com/link/to/${encodeURIComponent(stop.name)},${stop.lat},${stop.lon}`} target="_blank" rel="noopener noreferrer">정류장 길찾기 ↗</a>
      </div>

      <div aria-live="polite">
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
        ) : arrivalStatus === "loading" ? <p>도착 시간을 조회하고 있어요.</p> :
          <>
            <p>{arrivalStatus === "ok" ? "지금은 도착 예측이 없어요." :
              arrivalStatus === "stale" ? "지난 예측은 시간이 지나 표시하지 않아요." :
              "새 도착 시간을 확인할 수 없어요."} 경기버스에서 정류장 이름과 방향을 확인하세요.</p>
            <a className="bus-check" href={timetableUrl} target="_blank" rel="noopener noreferrer">경기버스에서 도착 시간 보기 ↗</a>
          </>}
      </div>

      <h3>{scheduleDay} 경유 노선 {routes.length || stop.routes.length}개</h3>
      {routes.length ? (
        <>
          <small>첫차와 막차는 기점이나 회차지에서 출발하는 시각이에요. 이 정류장의 도착 시각과 다를 수 있어요.</small>
          <ul>{routes.map(r => <TimetableRow key={r.id} route={r} />)}</ul>
          <div className="bus-meta">
            <span>경기버스정보 · {scheduleAt?.slice(0, 10)} 수집</span>
            <a href={timetableUrl} target="_blank" rel="noopener noreferrer">노선 검색 ↗</a>
          </div>
        </>
      ) : <p>{stop.routes.map(r => r.route_no).join(" · ")}</p>}
    </section>
  );
}
