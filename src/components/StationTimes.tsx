"use client";

import { useEffect, useState } from "react";
import { DAY_MS, seoulDay } from "@/lib/service-day";
import { days, minutes, stationSchedule, type Day, type Selection } from "@/lib/station-times";
import { StationTransfer } from "./StationTransfer";
import { modes, StationIcon, type StationMode } from "./StationIcon";
import "./station-times.css";

type Schedule = ReturnType<typeof stationSchedule>;
type Departure = Schedule["rows"][number];

const clock = (time: string) => minutes(time) % 1440;
const afterMidnight = (row: Departure) => minutes(row.time) >= 1440;
const hour = (row: Departure) => Math.floor(minutes(row.time) / 60);
const bands = [
  { from: 5, to: 10, label: "아침" }, { from: 10, to: 15, label: "낮" },
  { from: 15, to: 20, label: "오후" }, { from: 20, to: 25, label: "밤" },
];
const bandFor = (row: Departure) => bands.findIndex(b => hour(row) >= b.from && hour(row) < b.to);
function waitLabel(wait: number) {
  if (!wait) return "출발 시각";
  return [wait >= 60 && Math.floor(wait / 60) + "시간", wait % 60 && wait % 60 + "분"].filter(Boolean).join(" ") + " 후";
}

function Service({ row }: { row: Departure }) {
  return <span className={row.service === "급행" ? "fast-train" : "rail-service"}>
    {row.service === "일반" ? "완행" : row.service}
  </span>;
}

function DepartureBoard({ schedule, train, up, now }: {
  schedule: Schedule; train: boolean; up: boolean; now: number;
}) {
  const { rows, automatic, tomorrow, spillover, display, day } = schedule;
  const [destination, setDestination] = useState("");
  const [express, setExpress] = useState(false);
  const [chosenBand, setBand] = useState<number | null>(null);
  const options = Array.from(new Set([...spillover, ...rows].map(row => row.destination)));
  const matches = (row: Departure) => (!destination || destination === row.destination) &&
    (!express || row.service === "급행");
  const filtered = rows.filter(matches);
  const late = spillover.filter(matches);
  const remaining = automatic ? filtered.filter(row => minutes(row.time) >= display.minute) : filtered;
  const upcoming = [...late, ...remaining];
  const ended = automatic && !upcoming.length && filtered.length > 0;
  // The next service day can have different destinations or no matching express.
  const tomorrowFirst = !ended ? undefined : destination || express
    ? stationSchedule(now + DAY_MS, train, up, null).rows.find(matches)
    : schedule.featured;
  const next = upcoming[0];
  const featured = next ?? tomorrowFirst;
  const label = ended ? "내일 첫차" : late.length ? "다음 출발 · 전날 운행분" :
    tomorrow ? "내일 첫차" : !automatic ? "첫차" : next && afterMidnight(next) ? "내일 출발" : "다음 출발";
  const wait = featured && automatic ? (late.length ? clock(featured.time) : minutes(featured.time))
    + (ended ? 1440 : 0) - display.minute : null;
  const first = filtered[0];
  const last = filtered.at(-1);
  const activeBand = chosenBand ?? (last ? bandFor(remaining[0] ?? last) : -1);
  const groups = bands.map(band => Array.from({ length: band.to - band.from }, (_, i) =>
    filtered.filter(row => hour(row) === band.from + i)));
  const peak = Math.max(1, ...groups.flat().map(group => group.length));
  const filteredLabel = destination || express ? "선택한 열차 운행" : "오늘 운행";
  const summary = automatic ? "오늘 운행" : tomorrow ? "내일 운행" : "직접 선택";

  return <>
    <div className="rail-ticket" aria-live="polite" aria-atomic="true">
      <div className="rail-status">
        <span>{summary} · {train ? "매일 동일" : days[day]}</span>
        <span>시간표 기준 · 한국 시간</span>
      </div>
      {ended && <strong className="rail-end">{filteredLabel} 종료</strong>}
      {featured ? <>
        <div className="rail-lead">
          <div>
            <small>{label}</small>
            <b>{featured.time}</b>
          </div>
          <div className="rail-bound">
            {wait !== null && <strong>{waitLabel(wait)}</strong>}
            <span>{featured.destination}행</span>
            <Service row={featured}/>
          </div>
          <StationIcon mode={train ? "rail" : "metro"}/>
        </div>
        {featured.destination === "병점" &&
          <div className="rail-note">병점 종착 · 수원역까지 한 번에 갈 수 없어요.</div>}
        {upcoming.length > 1 && <div className="rail-follow" aria-label="이후 출발">
          {upcoming.slice(1, 3).map(row => <div key={row.time}>
            <b>{afterMidnight(row) && !late.includes(row) && "익일 "}{row.time}</b>
            <span>{row.destination}행</span><Service row={row}/>
          </div>)}
        </div>}
      </> : <div className="rail-empty">{ended ? "내일 같은 조건의 열차가 없어요." : "이 조건에 맞는 열차가 없어요."}</div>}
    </div>
    {train && <div className="station-links rail-book">
      <a href="https://www.korail.com/" target="_blank" rel="noreferrer">승차권 예매 ↗</a>
      <a href="https://www.korail.com/ticket/reserve/guide/faq" target="_blank" rel="noreferrer">예매 안내</a>
      <small>코레일에서 출발역 오산과 이용 날짜를 선택하고 정차역·좌석을 확인하세요.</small>
    </div>}
    <div className="rail-filters">
      <select value={destination} aria-label="종착역 선택" onChange={e => {
        setDestination(e.target.value); setBand(null);
      }}>
        <option value="">모든 행선지</option>
        {options.map(name => <option key={name} value={name}>{name}행</option>)}
      </select>
      {!train && <button type="button" aria-pressed={express} onClick={() => {
        setExpress(!express); setBand(null);
      }}>급행만</button>}
      {(destination || express) && <button type="button" onClick={() => {
        setExpress(false); setDestination(""); setBand(null);
      }}>초기화</button>}
    </div>
    {destination && <div className="rail-filter-note">종착역 기준이에요. 중간에 정차하는 열차는 포함하지 않아요.</div>}
    {late.length > 0 && <div className="station-late">
      <b>전날 운행분 · 오늘 새벽 출발</b>
      <ol aria-label="자정 이후 남은 전날 운행분">
        {late.map(row => <li key={row.time} aria-current={row === next ? "time" : undefined}>
          <b>{row.time}</b><span>{row.destination}행</span><Service row={row}/>
        </li>)}
      </ol>
    </div>}
    {first && last && <section className="rail-dayboard" aria-label="선택한 운행일 시간표">
      <div className="rail-dayline">
        <span>첫차 <b>{first.time}</b></span>
        <span>{filtered.length}편</span>
        <span>막차 <b>{afterMidnight(last) && "익일 "}{last.time}</b></span>
      </div>
      {!train && <div className="rail-bands" role="group" aria-label="시간대별 출발 편수">
        {bands.map((band, i) => {
          const count = groups[i].flat().length;
          return <button key={band.from} type="button" aria-pressed={activeBand === i}
            disabled={!count} onClick={() => setBand(i)}
            aria-label={band.label + " " + band.from + "시부터 " + (band.to > 24 ? "다음 날 1" : band.to) + "시 전까지 " + count + "편"}>
            <span className="rail-bars" aria-hidden="true">
              {groups[i].map((group, j) => <i key={j} style={{ height: group.length / peak * 100 + "%" }}/>)}
            </span>
            <b>{band.label}</b><span>{count}편</span>
            <small>{band.from}~{band.to === 25 ? "00" : band.to - 1}시</small>
          </button>;
        })}
      </div>}
      <div className="rail-flow-title">
        <strong>{train ? "매일" : days[day]} · {up ? "상행" : "하행"} 시간표</strong>
        {!train && chosenBand !== null && <button type="button" onClick={() => setBand(null)}>
          {automatic && remaining.length ? "다음 열차로" : ended ? "막차로" : "첫차로"}
        </button>}
      </div>
      <ol className="rail-flow" aria-label="출발 시각과 목적지">
        {(train ? groups.flat() : groups[activeBand]).filter(group => group.length).map(group =>
          <li key={hour(group[0])}>
            <b>{afterMidnight(group[0]) && <small>다음 날</small>}{group[0].time.slice(0, 2)}시</b>
            <div>{group.map(row =>
              <div className="rail-stop" key={row.time + row.destination + row.service}
                aria-current={automatic && row === next ? "time" : undefined}
                data-past={automatic && minutes(row.time) < display.minute}>
                <b>{row.time}</b><span>{row.destination}행</span><Service row={row}/>
              </div>)}</div>
          </li>)}
      </ol>
    </section>}
  </>;
}
export function StationTimes() {
  const [now, setNow] = useState(Date.now);
  const [mode, setMode] = useState<StationMode>("metro");
  const train = mode === "rail";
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

  const schedule = stationSchedule(now, train, up, manual);
  const { display, day, table, automatic, tomorrow } = schedule;
  function selectDate(next: boolean) {
    setManual(next ? { date: seoulDay(new Date(now)).date, day: "tomorrow" } : null);
  }
  function chooseDay(id: Day) {
    if (tomorrow && id === day) return;
    const today = seoulDay(new Date(now));
    setManual(id === today.train ? null : { date: today.date, day: id });
  }
  return (
    <section className="station-times" aria-label="오산역 출발 시간표">
      <div className="station-options station-modes" role="group" aria-label="교통수단">
        {modes.map(({id,label})=>
          <button key={id} type="button" aria-pressed={mode===id} onClick={()=>{
            setMode(id);
            if (id!=="metro" && !tomorrow) setManual(null);
          }}>
            <StationIcon mode={id}/>
            <span>{label}</span>
            {mode===id && <svg aria-hidden="true" viewBox="0 0 18 18" width="16" height="16">
              <circle cx="9" cy="9" r="9" fill="currentColor"/>
              <path d="m5 9 2.5 2.5L13 6" stroke="var(--primary)" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" fill="none"/>
            </svg>}
          </button>)}
      </div>
      {mode==="coach" ? <StationTransfer now={now} tomorrow={tomorrow} selectDate={selectDate}/> : <>
        <div className="station-options rail-direction" role="group" aria-label="운행 방향">
          <button type="button" aria-pressed={up} onClick={() => setUp(true)}>상행 · {train ? "서울·용산" : "수원 방면"}</button>
          <button type="button" aria-pressed={!up} onClick={() => setUp(false)}>하행 · {train ? "부산·목포 등" : "평택 방면"}</button>
        </div>
        <div className="station-calendar rail-calendar">
          {!automatic && !tomorrow ? <b>요일별 시간표</b> :
            <time dateTime={display.date}>{tomorrow ? "내일" : "오늘"} {display.month}월 {display.dayOfMonth}일 ({display.name})
              {display.holiday && <strong> {display.holiday}</strong>}</time>}
          <button type="button" onClick={() => selectDate(automatic)}>{automatic ? "내일 보기" : "오늘로 돌아가기"}</button>
        </div>
        {!train && <div className="station-options station-week rail-week" role="group" aria-label="운행일 선택">
          {(Object.keys(days) as Day[]).map(id => <button type="button" key={id}
            aria-pressed={day === id} onClick={() => chooseDay(id)}>{days[id]}</button>)}
        </div>}
        <DepartureBoard key={[train, up, display.date, day, automatic].join("-")}
          schedule={schedule} train={train} up={up} now={now}/>
        <p className="small muted">{table.asOf} 기준 · 한국 시간 · 실시간 운행 정보는 반영되지 않아요.</p>
        {train && <div className="station-links">
          <a href="https://play.google.com/store/apps/details?id=com.korail.talk" target="_blank" rel="noreferrer">코레일+ 안드로이드</a>
          <a href="https://apps.apple.com/kr/app/id1000558562" target="_blank" rel="noreferrer">코레일+ 아이폰</a>
        </div>}
      </>}
    </section>
  );
}
