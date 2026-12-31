"use client";

import { useEffect, useState } from "react";
import { DAY_MS, seoulDay } from "@/lib/service-day";
import metro from "@/lib/map/osan-metro.json";
import rail from "@/lib/map/osan-rail.json";
import "./station-times.css";

const days = { weekday: "평일", saturday: "토요일", holiday: "일·공휴일" };
type Day = keyof typeof days;

function minutes(time: string) {
  const [h, m] = time.split(":").map(Number);
  return (h || 24) * 60 + m;
}

export function StationTimes() {
  const [now, setNow] = useState(Date.now);
  const [train, setTrain] = useState(false);
  const [up, setUp] = useState(true);
  const [manual, setManual] = useState<{ date: string; day: Day } | null>(null);

  useEffect(() => {
    let timer: number;
    const refresh = () => {
      window.clearTimeout(timer);
      if (document.hidden) return;
      const current = Date.now();
      setNow(current);
      timer = window.setTimeout(refresh, 60_000 - current % 60_000);
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  const today = seoulDay(new Date(now));
  const { date, minute, month, dayOfMonth } = today;
  const table = train ? rail : metro;
  // A manual timetable is valid only for the Seoul date it was chosen on.
  const automatic = train || !manual || manual.date !== date;
  const day = automatic ? today.train : manual.day;
  const dayLabel = train ? "매일 동일" : days[day];
  const departures = (d: Day) => table.rows.filter(row =>
    row.direction === (up ? "up" : "down") && (row.day === "daily" || row.day === d)
  ).sort((a, b) => minutes(a.time) - minutes(b.time));
  const rows = departures(day);
  // The timetable groups post-midnight trains under the previous service day.
  const late = minute < 60 && automatic
    ? departures(seoulDay(new Date(now - DAY_MS)).train).find(row => minutes(row.time) >= 1440 + minute)
    : undefined;
  const next = automatic ? late ?? rows.find(row => minutes(row.time) >= minute) : undefined;
  const firstTomorrow = !next && automatic
    ? departures(seoulDay(new Date(now + DAY_MS)).train)[0] : undefined;
  const featured = next ?? firstTomorrow ?? rows[0];

  return (
    <section className="station-times" aria-label="오산역 출발 시간표">
      <div className="station-options" role="group" aria-label="열차 종류">
        <button type="button" aria-pressed={!train} onClick={() => setTrain(false)}>1호선 전철</button>
        <button type="button" aria-pressed={train} onClick={() => { setTrain(true); setManual(null); }}>일반열차</button>
      </div>
      <div className="station-options" role="group" aria-label="운행 방향">
        <button type="button" aria-pressed={up} onClick={() => setUp(true)}>상행 · 수원 방면</button>
        <button type="button" aria-pressed={!up} onClick={() => setUp(false)}>하행 · 평택 방면</button>
      </div>
      <div className="station-day">
        <time dateTime={date}>오늘 {date.slice(0, 4)}년 {month}월 {dayOfMonth}일 ({today.name})</time>
        {today.holiday && <strong>{today.holiday}</strong>}
        <span>한국 시간</span>
      </div>
      <div className="station-calendar">
        <b aria-live="polite">{automatic ? "오늘 운행" : "직접 선택"} · {dayLabel}</b>
        {!automatic && <button type="button" onClick={() => setManual(null)}>오늘로 돌아가기</button>}
      </div>
      {!train && (
        <div className="station-options station-week" role="group" aria-label="운행일 선택">
          {(Object.keys(days) as Day[]).map(id => (
            <button type="button" key={id} aria-pressed={day === id}
              onClick={() => setManual(id === today.train ? null : { date, day: id })}>
              {days[id]}
            </button>
          ))}
        </div>
      )}
      {featured && <div className="station-next" aria-live="polite">
        <span>{late ? "다음 출발 · 전날 운행분" : firstTomorrow ? "내일 첫차" : !next ? "첫차" : minutes(next.time) >= 1440 ? "내일 출발" : "다음 출발"}</span>
        <b>{featured.time}</b>
        <strong>{featured.destination}행</strong>
        <span className={featured.service === "급행" ? "fast-train" : ""}>{featured.service}</span>
      </div>}
      <details key={String(train) + up + date + day}>
        <summary>{train ? "매일" : days[day]} 시간표 · {rows.length}편</summary>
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
      <p className="small muted">{table.asOf} 기준 · 실시간 운행 정보는 반영되지 않아요.</p>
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
