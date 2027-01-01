"use client";

import { useEffect, useState } from "react";
import type { WeatherView } from "@/lib/live/openmeteo";
import { DAY_MS, seoulDay } from "@/lib/service-day";
import { weatherBrief, type Dust } from "@/lib/weather-status";
import { winterShortcut } from "@/lib/local-services/guide";
import { healthSummary } from "@/lib/home-health";
import { tomorrowNotice } from "@/lib/home-range";
import "./daily-brief.css";

type Event = Parameters<typeof tomorrowNotice>[1][number];
type Pharmacy = Parameters<typeof healthSummary>[0][number];
type Props<E, P> = {
  weather: WeatherView;
  air?: Dust;
  stop?: string;
  stopNo?: string;
  example?: {route_no:string;next_stop:string};
  other?: import("@/lib/stop-directory").Platform;
  onOther?:(id:string)=>void;
  stopAlternatives?: number;
  onStops?:()=>void;
  stopDirection?: string;
  stopDistance?: number;
  routeNumbers?: string[];
  arrival?: { vehicle_type?:string; route_name: string | null; predict_min: string | null; next_stop?: string | null };
  onArrivalNeeded?:(needed:boolean)=>void;
  arrivalAt: string | null;
  arrivalStatus: string;
  home: Parameters<typeof tomorrowNotice>[0];
  events: E[];
  places: P[];
  loaded: boolean;
  failure?: {pending?: boolean; retry: () => void; previous:boolean};
  onDay: (sheet:"weather"|"health"|"bus",date:string)=>void;
  onEvent: (item: E) => void;
  onSheet: (sheet: "bus" | "today" | "traffic" | "news" | "health" | "weather") => void;
};

export function DailyBrief<E extends Event, P extends Pharmacy>(props: Props<E, P>) {
  const { weather, air, arrival, arrivalStatus, arrivalAt, stop, events, places, onSheet } = props;
  const [now, setNow] = useState(Date.now);
  const [choice, setChoice] = useState<{ night: boolean; period: string }>();
  useEffect(() => {
    const tick = () => { if (!document.hidden) setNow(Date.now()); };
    const timer = window.setInterval(tick, 15000);
    document.addEventListener("visibilitychange", tick);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
    };
  }, []);

  const day = seoulDay(new Date(now));
  const tomorrow = seoulDay(new Date(now + DAY_MS));
  const evening = day.minute >= 17 * 60;
  const period = day.date + (evening ? "pm" : "am");
  const night = choice?.period === period ? choice.night : evening;
  const {onArrivalNeeded}=props;
  const needsArrival=!night && !!stop && (!props.failure || props.failure.previous);
  useEffect(()=>{onArrivalNeeded?.(needsArrival)},[needsArrival,onArrivalNeeded]);
  const notice = night ? tomorrowNotice(props.home,events,tomorrow.date) : undefined;
  const event = notice?.item;
  const stationLink = night ? "#site-osan-station/tomorrow" : "#site-osan-station";
  const date = `${tomorrow.month}/${tomorrow.dayOfMonth}(${tomorrow.name})${tomorrow.holiday ? " " + tomorrow.holiday : ""}`;
  const calendar = { weekday: "평일", saturday: "토요일", holiday: "일·공휴일" }[tomorrow.train];
  const [first, setFirst] = useState<{ train: string; text: string }>();
  const showTrains = night && !event;
  useEffect(() => {
    if (!showTrains || first?.train === tomorrow.train) return;
    let active = true;
    // Reuse the station timetable only when needed. 00:xx belongs to the
    // previous service day, so it cannot be the following morning's first train.
    void import("@/lib/map/osan-metro.json").then(({ default: table }) => {
      const times = ["up", "down"].map(direction =>
        table.rows.filter(row => row.day === tomorrow.train && row.direction === direction && !row.time.startsWith("00:"))
          .map(row => row.time).sort()[0]);
      if (active && times.every(Boolean)) {
        setFirst({ train: tomorrow.train, text: `수원 방면 ${times[0]} · 평택 방면 ${times[1]}` });
      }
    }).catch(() => {});
    return () => { active = false; };
  }, [showTrains, tomorrow.train, first?.train]);

  const { weatherSummary, source } = weatherBrief(weather,air,night,now);
  const weatherText = `${weatherSummary} · ${source} · 날씨 상세 보기`;

  const age = arrivalAt ? now - Date.parse(arrivalAt) : Infinity;
  const minutes = arrival?.predict_min?.trim();
  const route = arrival?.route_name?.trim();
  const predicted = arrivalStatus === "ok" && age >= -30000 && age < 120000 && route && minutes && /^\d+$/.test(minutes);
  const routes = [...new Set(props.routeNumbers?.map(n => String(n).trim()).filter(Boolean))];
  const showArrival = predicted && route.length <= 7;
  const bus = showArrival
    ? `${route.replace(/번$/, "") + "번 · "}${Number(minutes) <= 1 ? "곧 도착" : minutes + "분 후"}`
    : routes.length===1 && routes[0].length<=6 ? routes[0].replace(/번$/,"")+"번 시간표" :
      routes.length ? `노선 ${routes.length}개` : "버스 시간표";
  const nextStop = (showArrival && arrival?.next_stop) || props.stopDirection;
  const example=props.example;
  const other=props.other;
  const second=other?.directionExamples?.[0];
  const toward=other?.direction ? "다음 · "+other.direction : second ? second.route_no+"번 → "+second.next_stop : "";
  const direction = showArrival && ["예약버스","전세버스"].includes(arrival?.vehicle_type ?? "") ? arrival?.vehicle_type : nextStop ? "다음 · " + nextStop : example ? example.route_no+"번 → "+example.next_stop : "노선별 방향 확인";
  const health = healthSummary(places,new Date(night ? now+DAY_MS : now),night);
  const dateForPanel = night ? tomorrow.date : day.date;

  return (
    <section className="daily-brief" aria-label="우리집 생활 안내" data-night={night}>
      <div className="brief-top">
        <button type="button" aria-pressed={!night} onClick={() => setChoice({ night: false, period })}>아침 출발</button>
        <button type="button" aria-pressed={night} onClick={() => setChoice({ night: true, period })}>내일 준비</button>
        <button type="button" className="brief-sky" title={weatherText} aria-label={weatherText} onClick={() => props.onDay("weather",dateForPanel)}>
          <strong>{weatherSummary}</strong><small>{source} · 상세 ›</small>
        </button>
      </div>
      {props.failure && !props.failure.previous && !night ? (
        <button type="button" className="brief-main" disabled={props.failure.pending} onClick={props.failure.retry}>
          <b>버스·주변 정보</b><strong>{props.failure.pending ? "다시 불러오는 중…" : "다시 시도 ›"}</strong>
          {!props.failure.pending && <span className="brief-full">연결하지 못했어요.</span>}
        </button>
      ) : night ? event ? (
        <button type="button" className="brief-main" onClick={() => props.onEvent(event)} title={event.title}>
          <b>{date}</b><strong>{notice?.label} ›</strong>
          <span className="brief-full">{notice?.rank===2 ? "오산시 전체 · " : ""}{event.title}</span>
        </button>
      ) : (
        <a className="brief-main" href={stationLink}>
          <b>{date}</b><strong>오산역 {calendar} 첫차 ›</strong>
          <span className="brief-full">{first?.train === tomorrow.train ? first.text : `1호선 ${calendar} 시간표 보기`}</span>
        </a>
      ) : stop ? (
        <div className="brief-platforms">
          <button type="button" className="brief-main" onClick={() => props.onDay("bus",dateForPanel)}
            title={[stop,props.stopNo,direction,routes.join(" · ")].filter(Boolean).join(" / ")}>
            <span className="brief-stop">
              <b>{stop}</b><strong>{props.stopNo}</strong>
            </span>
            <span>{direction}</span>
            <span className="brief-ride"><strong>{bus}</strong>
              {props.stopDistance!=null && <small>{props.stopDistance}m ›</small>}</span>
          </button>
          {other && <button className="brief-other" type="button" onClick={()=>props.onOther?.(other.station_id)}
            title={[other.name,other.station_no,toward].filter(Boolean).join(" / ")}>
            <span className="brief-other-name"><b>{other.name}</b><strong>{other.station_no}</strong></span>
            <span>{toward || other.routes.slice(0,3).map(r=>r.route_no).join(" · ")}</span>
            <span className="brief-ride"><strong>도착 보기</strong><small>{other.dist_m}m ›</small></span>
          </button>}
        </div>
      ) : (
        <button type="button" className="brief-main" onClick={() => onSheet("traffic")}>
          <b>출근길 교통</b><strong>도로 상황·CCTV ›</strong>
        </button>
      )}
      {!night && winterShortcut(weather,now) &&
        <a className="brief-winter" href="#services/ice">겨울길 준비 · 결빙 이력과 제설함 ›</a>}
      <div className="brief-links">
        {!night && props.onStops && <button type="button" className="brief-stops" onClick={props.onStops}>
          <strong>정류장 전체 ›</strong>
          <small>{props.stopAlternatives ? "집 근처 "+props.stopAlternatives+"곳" : "오산 전역"}</small>
        </button>}
        {night && stop && <button type="button" onClick={() => props.onDay("bus",dateForPanel)}>내일 버스 시간표</button>}
        {(!night || event) && <a href={stationLink}>오산역 시간표</a>}
        <button type="button" className="brief-health" onClick={() => props.onDay("health",dateForPanel)}>
          <strong>{night ? "내일 병의원·약국" : "병의원·약국"} ›</strong>
          <small>{props.failure ? props.loaded ? "이전 목록 · 시간 확인" : "연결 후 확인할 수 있어요" : health}</small>
        </button>
      </div>
    </section>
  );
}
