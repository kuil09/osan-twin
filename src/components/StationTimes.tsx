"use client";

import { useEffect, useState } from "react";
import { seoulDay } from "@/lib/service-day";
import { days, minutes, stationSchedule, type Day, type Selection } from "@/lib/station-times";
import { StationTransfer } from "./StationTransfer";
import "./station-times.css";

export function StationTimes() {
  const [now, setNow] = useState(Date.now);
  const [train, setTrain] = useState(false);
  const [transfer, setTransfer] = useState(false);
  const [up, setUp] = useState(true);
  const [manual, setManual] = useState<Selection | null>(() =>
    typeof window !== "undefined" && window.location.hash === "#site-osan-station/tomorrow"
      ? { date: seoulDay(new Date(now)).date, day: "tomorrow" } : null);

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

  const { display, day, table, automatic, tomorrow, rows, spillover, next, featured, label } =
    stationSchedule(now, train, up, manual);
  const { date, month, dayOfMonth } = display;
  const dayLabel = train ? "매일 동일" : days[day];

  function chooseDay(id: Day) {
    if (tomorrow && id === day) return;
    const today = seoulDay(new Date(now));
    setManual(id === today.train ? null : { date: today.date, day: id });
  }

  return (
    <section className="station-times" aria-label="오산역 출발 시간표">
      <div className="station-options station-modes" role="group" aria-label="교통수단">
        <button type="button" aria-pressed={!transfer && !train} onClick={() => { setTransfer(false); setTrain(false); }}>1호선 전철</button>
        <button type="button" aria-pressed={!transfer && train} onClick={() => { setTransfer(false); setTrain(true); if (!tomorrow) setManual(null); }}>일반열차</button>
        <button type="button" aria-pressed={transfer} onClick={() => { setTransfer(true); if (!tomorrow) setManual(null); }}>시외·공항버스</button>
      </div>
      {transfer ? <StationTransfer now={now} tomorrow={tomorrow}
        selectDate={nextDay => setManual(nextDay ? { date: seoulDay(new Date(now)).date, day: "tomorrow" } : null)} /> : <>
      <div className="station-options" role="group" aria-label="운행 방향">
        <button type="button" aria-pressed={up} onClick={() => setUp(true)}>상행 · 수원 방면</button>
        <button type="button" aria-pressed={!up} onClick={() => setUp(false)}>하행 · 평택 방면</button>
      </div>
      <div className="station-day">
        <time dateTime={date}>{tomorrow ? "내일" : "오늘"} {date.slice(0, 4)}년 {month}월 {dayOfMonth}일 ({display.name})</time>
        {display.holiday && <strong>{display.holiday}</strong>}
        <span>한국 시간</span>
      </div>
      <div className="station-calendar">
        <b aria-live="polite">{automatic ? "오늘 운행" : tomorrow ? "내일 운행" : "직접 선택"} · {dayLabel}</b>
        {!automatic && <button type="button" onClick={() => setManual(null)}>오늘로 돌아가기</button>}
      </div>
      {!train && (
        <div className="station-options station-week" role="group" aria-label="운행일 선택">
          {(Object.keys(days) as Day[]).map(id => (
            <button type="button" key={id} aria-pressed={day === id}
              onClick={() => chooseDay(id)}>
              {days[id]}
            </button>
          ))}
        </div>
      )}
      {featured && <div className="station-next" aria-live="polite">
        <span>{label}</span>
        <b>{featured.time}</b>
        <strong>{featured.destination}행</strong>
        <span className={featured.service === "급행" ? "fast-train" : ""}>{featured.service}</span>
        {featured.destination === "병점" && <small>병점 종착 · 수원역까지 한 번에 갈 수 없어요.</small>}
      </div>}
      {spillover.length > 0 && <div className="station-late">
        <b>{month}월 {dayOfMonth}일 출발 · 전날 운행분</b>
        <ol aria-label="자정 이후 남은 전날 운행분">
          {spillover.map(row => (
            <li key={row.time} aria-current={row === next ? "time" : undefined}>
              <b>{row.time}</b><span>{row.destination}행</span><span>{row.service}</span>
            </li>
          ))}
        </ol>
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
      </>}
    </section>
  );
}
