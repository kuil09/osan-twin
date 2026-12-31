"use client";

import { useEffect, useState } from "react";
import type { WeatherView } from "@/lib/live/openmeteo";
import "./daily-brief.css";

type Event = { title: string; start: string | null; deadline: string | null };
type Pharmacy = { kind: string; name: string; closes_at: string | null; open: boolean | null };
type Props<E, P> = {
  weather: WeatherView;
  air: string;
  stop?: string;
  arrival?: { route_name: string | null; predict_min: string | null };
  arrivalAt: string | null;
  arrivalStatus: string;
  events: E[];
  places: P[];
  loaded: boolean;
  onEvent: (item: E) => void;
  onPharmacy: (item: P) => void;
  onSheet: (sheet: "bus" | "today" | "traffic" | "news") => void;
};

const dateKey = (epoch: number) => new Date(epoch + 9 * 3600000).toISOString().slice(0, 10);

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

  const today = dateKey(now);
  const tomorrow = dateKey(now + 86400000);
  const hour = new Date(now + 9 * 3600000).getUTCHours();
  const period = today + (hour >= 17 ? "pm" : "am");
  const night = choice?.period === period ? choice.night : hour >= 17;
  const due = events.find(event => event.deadline?.slice(0, 10) === tomorrow);
  const event = due ?? events.find(event => event.start?.slice(0, 10) === tomorrow);
  const pharmacy = places.find(place => place.kind === "pharmacy" && place.open);
  const stamp = weather.observed_at;
  const observed = stamp ? Date.parse(/[Z+]|-\d\d:\d\d$/.test(stamp) ? stamp : stamp + "+09:00") : NaN;
  const fresh = Number.isFinite(observed) && dateKey(observed) === today && now - observed < 3 * 3600000;
  const forecast = night && fresh ? weather.days.find(day => day.name === "내일") : null;
  const weatherText = forecast && forecast.tmn != null && forecast.tmx != null
    ? `내일 ${forecast.tmn}~${forecast.tmx}°${forecast.pop == null ? "" : " · 강수 " + forecast.pop + "%"}`
    : [
        !fresh && (stamp ? stamp.slice(5, 16).replace("T", " ") : "관측 시각 미상"),
        weather.temp_c != null && Math.round(weather.temp_c) + "°", weather.label, fresh && air,
      ].filter(Boolean).join(" · ");

  const age = arrivalAt ? now - Date.parse(arrivalAt) : Infinity;
  const predicted = arrivalStatus === "ok" && age >= -30000 && age < 120000 && arrival?.predict_min != null && arrival.route_name;
  const bus = predicted ? `${arrival.route_name}번 · ${Number(arrival.predict_min) <= 1 ? "곧 도착" : arrival.predict_min + "분 후"}`
    : arrivalStatus === "loading" ? "도착 조회 중" : arrivalStatus === "stale" ? "도착 갱신 지연" : arrivalStatus === "ok" && !arrival ? "도착 예정 없음" : "도착 정보 미확인";

  return (
    <section className="daily-brief" aria-label="우리집 생활 안내" data-night={night}>
      <div className="brief-top">
        <button type="button" aria-pressed={!night} onClick={() => setChoice({ night: false, period })}>아침 출발</button>
        <button type="button" aria-pressed={night} onClick={() => setChoice({ night: true, period })}>내일 준비</button>
        <button type="button" className="brief-sky" title={weatherText} onClick={() => onSheet("today")}>{weatherText}</button>
      </div>
      {night ? (
        <button type="button" className="brief-main" onClick={() => event ? props.onEvent(event) : onSheet("news")}>
          <b>{due ? "내일 마감" : "내일 일정"}</b>
          <span>{event?.title ?? (props.loaded ? "새로 시작하거나 마감하는 일정 없음" : "일정 확인 중")}</span>
        </button>
      ) : (
        <button type="button" className="brief-main" onClick={() => onSheet(stop ? "bus" : "traffic")}>
          <b>{stop ? bus : "출근길 교통"}</b>
          <span>{stop ?? "주변 도로 상황 보기"}</span>
        </button>
      )}
      <div className="brief-links">
        <button type="button" onClick={() => onSheet("traffic")}>도로 상황</button>
        <a href="#site-osan-station">오산역 시간표</a>
        <button type="button" onClick={() => pharmacy ? props.onPharmacy(pharmacy) : onSheet("today")}>
          {pharmacy ? `${pharmacy.name} · ${pharmacy.closes_at ? pharmacy.closes_at + "까지" : "영업 중"}` : "주변 영업 정보"}
        </button>
      </div>
    </section>
  );
}
