"use client";

import { useState } from "react";
import { StationIcon } from "./StationIcon";
import { terminal, transferDate, transfers } from "@/lib/station-transfer";

export function StationTransfer({ now, tomorrow, selectDate }: {
  now: number; tomorrow: boolean; selectDate: (tomorrow: boolean) => void;
}) {
  const [index, setIndex] = useState(0);
  const item = transfers[index];
  const day = transferDate(now, tomorrow);
  return <section className="station-transfer" aria-label="오산역 시외·공항버스 환승">
    <b>오산역환승센터 2층 · 시외버스 승차장</b>
    <p>열차에서 내려 환승센터 2층 대합실로 이동하세요. 발매기에서 표를 사고 승차권과 전광판에서 타는 곳을 확인하세요.</p>
    <div className="station-options station-week" role="group" aria-label="버스 목적지">
      {transfers.map((route, i) => <button key={route.destination} type="button" aria-pressed={index === i}
        onClick={() => setIndex(i)}>{route.destination}</button>)}
    </div>
    <div className="station-calendar">
      <time dateTime={day.date}>{tomorrow ? "내일" : "오늘"} {day.month}월 {day.dayOfMonth}일 ({day.name}) · {day.label}</time>
      <button type="button" onClick={() => selectDate(!tomorrow)}>{tomorrow ? "오늘로 돌아가기" : "내일 보기"}</button>
    </div>
    <div className="station-next" aria-live="polite">
      <StationIcon mode="coach"/>
      <strong>{item.routes.join(" · ")}번</strong><span>대원고속 · {item.origin === "오산역" ? "오산역 출발" : "오산역 경유"}</span>
      <small>{item.via}</small>
    </div>
    <p>버스타고에서 출발지 <b>오산</b>, 도착지 <b>{item.destination}</b>과 {day.month}월 {day.dayOfMonth}일을 선택해 운행 여부·요금·좌석을 확인하세요.</p>
    <div className="station-links">
      <a href={terminal.booking} target="_blank" rel="noreferrer">버스타고 조회·예매</a>
      <a href={"tel:"+item.phone}>{item.contact} {item.phone}</a>
    </div>
    <p className="transfer-caution">{item.caution}</p>
    <details key={item.destination}>
      <summary>오산역 {item.origin === "오산역" ? "출발" : "경유"} 참고 시각{item.alternate ? " · 첫차 제외" : ""}</summary>
      <p className="small muted">{item.asOf} 기준 · 요일별 구분이 없는 참고표로, 선택한 날짜의 운행을 보장하지 않아요.</p>
      <div className="transfer-grid">
        {item.times.map(time => <span key={time}>{time}{item.sema?.includes(time) && <small> 세마</small>}</span>)}
      </div>
      {item.sema && <p>‘세마’는 세마역에도 정차하는 8834-1번이에요.</p>}
      <div className="station-links">
        <a href={item.url} target="_blank" rel="noreferrer">{item.source}</a>
        {item.alternate && <a href={item.alternate} target="_blank" rel="noreferrer">첫차 비교</a>}
      </div>
    </details>
    <p className="small muted">노선 확인 {terminal.checkedAt} {item.phone !== terminal.phone && <> · 승차장 문의 <a href={"tel:"+terminal.phone}>환승센터 {terminal.phone}</a></>}</p>
    <a href={terminal.routes} target="_blank" rel="noreferrer">경기버스정보 노선 안내</a>
  </section>;
}
