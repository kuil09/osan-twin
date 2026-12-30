"use client";

import { useEffect, useState } from "react";
import metro from "@/lib/map/osan-metro.json";
import rail from "@/lib/map/osan-rail.json";
import "./station-times.css";

// Generated from data/pharmacies.json → open_now_spec.holidays.
const holidays = new Set(["2026-12-25", "2027-01-01", "2027-02-06", "2027-02-07", "2027-02-08", "2027-02-09", "2027-03-01", "2027-05-01", "2027-05-03", "2027-05-05", "2027-05-13", "2027-06-06", "2027-07-17", "2027-07-19", "2027-08-15", "2027-08-16", "2027-09-14", "2027-09-15", "2027-09-16", "2027-10-03", "2027-10-04", "2027-10-09", "2027-10-11", "2027-12-25", "2027-12-27"]);
const days = { weekday: "평일", saturday: "토요일", holiday: "일·공휴일" };
type Day = keyof typeof days;
const dayMs = 86_400_000;

function serviceDay(kst: Date): Day {
  if (kst.getUTCDay() === 0 || holidays.has(kst.toISOString().slice(0, 10))) return "holiday";
  return kst.getUTCDay() === 6 ? "saturday" : "weekday";
}

function minutes(time: string) {
  const [h, m] = time.split(":").map(Number);
  return (h || 24) * 60 + m;
}

export function StationTimes() {
  const [now, setNow] = useState(Date.now);
  const [train, setTrain] = useState(false);
  const [up, setUp] = useState(true);
  const [selection, setSelection] = useState<Day | "today">("today");

  useEffect(() => {
    const refresh = () => { if (!document.hidden) setNow(Date.now()); };
    const timer = window.setInterval(refresh, 15_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  const kst = new Date(now + 9 * 3600_000);
  const minute = kst.getUTCHours() * 60 + kst.getUTCMinutes();
  const today = serviceDay(kst);
  const table = train ? rail : metro;
  const day = selection === "today" ? today : selection;
  const departures = (d: Day) => table.rows.filter(row =>
    row.direction === (up ? "up" : "down") && (row.day === "daily" || row.day === d)
  ).sort((a, b) => minutes(a.time) - minutes(b.time));
  const rows = departures(day);
  // The timetable groups post-midnight trains under the previous service day.
  const late = minute < 60 && selection === "today"
    ? departures(serviceDay(new Date(kst.getTime() - dayMs))).find(row => minutes(row.time) >= 1440 + minute)
    : undefined;
  const next = selection === "today" ? late ?? rows.find(row => minutes(row.time) >= minute) : undefined;
  const firstTomorrow = !next && selection === "today"
    ? departures(serviceDay(new Date(kst.getTime() + dayMs)))[0] : undefined;
  const featured = next ?? firstTomorrow ?? rows[0];

  return (
    <section className="station-times" aria-label="오산역 출발 시간표">
      <div className="station-options" role="group" aria-label="열차 종류">
        <button type="button" aria-pressed={!train} onClick={() => setTrain(false)}>1호선 전철</button>
        <button type="button" aria-pressed={train} onClick={() => setTrain(true)}>일반열차</button>
      </div>
      <div className="station-options" role="group" aria-label="운행 방향">
        <button type="button" aria-pressed={up} onClick={() => setUp(true)}>상행 · 수원 방면</button>
        <button type="button" aria-pressed={!up} onClick={() => setUp(false)}>하행 · 평택 방면</button>
      </div>
      <div className="station-day">
        <label>운행일
          <select value={selection} onChange={e => setSelection(e.target.value as Day | "today")}>
            <option value="today">오늘 · {days[today]}</option>
            {Object.entries(days).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        </label>
        <span>시간표 기준 · 실시간 아님</span>
      </div>
      {featured && <div className="station-next" aria-live="polite">
        <span>{firstTomorrow ? "내일 첫차" : next ? (next !== late && minutes(next.time) >= 1440 ? "내일 출발" : "다음 출발") : "첫차"}</span>
        <b>{featured.time}</b>
        <strong>{featured.destination}행</strong>
        <span className={featured.service === "급행" ? "fast-train" : ""}>{featured.service}</span>
      </div>}
      <details key={String(train) + up + selection}>
        <summary>하루 시간표 · {rows.length}편</summary>
        <ol aria-label="출발 시각과 목적지">
          {rows.map(row => (
            <li key={row.time + row.service + row.destination} aria-current={row === next ? "time" : undefined}>
              <b>{minutes(row.time) >= 1440 && <small>다음 날 </small>}{row.time}</b>
              <span>{row.destination}행</span>
              <span className={row.service === "급행" ? "fast-train" : ""}>{row.service}</span>
            </li>
          ))}
        </ol>
      </details>
      <p className="small muted"><a href={table.url} target="_blank" rel="noreferrer">시간표 출처</a> · {table.asOf} 기준</p>
      {train && <>
        <p className="small">코레일 홈페이지나 코레일+에서 출발역을 오산으로 선택하고 도착역과 날짜를 입력하세요. 열차와 좌석을 고른 뒤 결제하고 승차권을 확인하세요.</p>
        <div className="station-links">
          <a href="https://www.korail.com/" target="_blank" rel="noreferrer">승차권 예매</a>
          <a href="https://www.korail.com/ticket/reserve/guide/faq" target="_blank" rel="noreferrer">예매 안내</a>
          <a href="https://play.google.com/store/apps/details?id=com.korail.talk" target="_blank" rel="noreferrer">코레일+ 안드로이드</a>
          <a href="https://apps.apple.com/kr/app/id1000558562" target="_blank" rel="noreferrer">코레일+ 아이폰</a>
        </div>
      </>}
    </section>
  );
}
