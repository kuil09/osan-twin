"use client";

import { useRef, type KeyboardEvent } from "react";
import Image from "next/image";
import { agendaFor, formatRange, monthDays, monthStart, offsetDate, week,
  type AgendaEntry, type CalendarState } from "@/lib/event-calendar";
import { clayIcon, lifeIcon } from "@/lib/clay-icons";
import { seoulDay } from "@/lib/service-day";
import type { LifeItem, NearbyPayload } from "./HomeApp";
import { BulletinBoard } from "./BulletinBoard";
import "./event-calendar.css";

type Props = {
  state:CalendarState;
  items:LifeItem[];
  select:(date:string)=>void;
  open:(item:LifeItem)=>void;
  location:(item:LifeItem)=>string;
  regional?:NearbyPayload["events"];
};

function caption(day:string) {
  const d=seoulDay(new Date(day));
  return d.month+"월 "+d.dayOfMonth+"일 ("+d.name+")";
}

export default function EventCalendar({state,items,select,open,location,regional}:Props) {
  const panel=useRef<HTMLDivElement>(null);
  const now=new Date();
  const today=seoulDay(now).date;
  const date=state.date && state.date>today ? state.date : today;
  const view=state.view;
  const {byDay,days,first,after,notices,periods,last}=agendaFor(items,date,now);
  const month=monthDays(first);
  const latest=monthStart(last)>monthStart(today,1)?monthStart(last):monthStart(today,1);
  const selected=byDay.get(date) ?? [];
  const next=days.filter(day=>day>date);
  const nextDay=next[0];
  const monthText=first.slice(0,4)+"년 "+month[0].month+"월";
  const change=(target:string, focus=false, reveal=false)=>{
    const day=target<today ? today : target;
    if (monthStart(day)>latest) return;
    select(day);
    const node=panel.current?.closest<HTMLElement>(".detail-sheet");
    if (node) node.scrollTop=0;
    // A sixth week can take the entire visible sheet on a short phone.
    // Move just far enough to read the first result after picking a date.
    if (node && reveal) requestAnimationFrame(()=>{
      if (!node.isConnected) return;
      const section=panel.current?.querySelector<HTMLElement>(".cal-selected");
      const row=section?.querySelector<HTMLElement>(".cal-row, .cal-empty");
      if (!row || !section) return;
      const move=row.getBoundingClientRect().bottom-node.getBoundingClientRect().bottom+12;
      const top=section.getBoundingClientRect().top-node.getBoundingClientRect().top-56;
      if (move>0) node.scrollTop=Math.max(0,Math.min(move,top));
    });
    if (focus) requestAnimationFrame(()=>panel.current?.querySelector<HTMLButtonElement>('[data-day="'+day+'"]')?.focus({preventScroll:true}));
  };
  const onKey=(e:KeyboardEvent<HTMLButtonElement>, day:string)=>{
    const step:Record<string,number>={ArrowUp:-7,ArrowDown:7,ArrowLeft:-1,ArrowRight:1};
    let to="";
    if (Object.hasOwn(step,e.key)) to=offsetDate(day,step[e.key]);
    if (e.key==="Home") to=first;
    if (e.key==="End") to=offsetDate(after,-1);
    if (e.key==="PageUp" || e.key==="PageDown") {
      const target=monthStart(day,e.key==="PageUp"?-1:1);
      to=offsetDate(target,Math.min(Number(day.slice(-2)),monthDays(target).length)-1);
    }
    if (to) { e.preventDefault();change(to,true); }
  };
  function row(item:LifeItem,labels:string[],action=false) {
    const where=location(item);
    return <button className="today-row cal-row" key={item.id} data-entry={item.id} type="button"
      onClick={()=>open(item)}>
      <Image unoptimized alt="" width={32} height={32} src={clayIcon(lifeIcon(item))} />
      <span className="cal-content">
        {!!labels.length && <span className="cal-line" data-action={action}>{labels.join(" · ")}</span>}
        <strong>{item.title}</strong>
        {where && <small>{where}</small>}
      </span>
      <span className="cal-arrow" aria-hidden="true">›</span>
    </button>;
  }
  const entryRow=(e:AgendaEntry<LifeItem>)=>row(e.item,e.labels,e.action);
  if (view==="notices") return <div className="cal-body cal-notices" ref={panel}>
    {!!notices.length && <>
      <h3>동네 공지</h3>
      {notices.map(item=>row(item,[item.published_at ? item.published_at.slice(0,10).replaceAll("-",".")+" 게시" : ""].filter(Boolean)))}
    </>}
    <BulletinBoard today={today} items={items} regional={regional}/>
  </div>;
  return <div className="cal-body" ref={panel}>
    <div className="cal-month">
      <button type="button" aria-label="이전 달" disabled={first<=monthStart(today)} onClick={()=>change(monthStart(first,-1))}>‹</button>
      <h3 aria-live="polite">{monthText}</h3>
      <button type="button" aria-label="다음 달" disabled={first>=latest} onClick={()=>change(after)}>›</button>
      <button type="button" className="cal-today" onClick={()=>change(today)}>{view==="periods"?"이번 달":"오늘"}</button>
    </div>
    {view==="periods" ? <section aria-label={monthText+" 장기 행사와 운영 기간"}>
      <p className="cal-hint">사흘 이상 이어지는 행사와 운영 기간이에요. 수업 요일과 쉬는 날은 각 안내에서 확인하세요.</p>
      {periods.length ? periods.map(item=>row(item,[formatRange(item,first.slice(0,4))])) :
        <p className="cal-empty">이달에 걸친 장기 행사가 없어요.</p>}
    </section> : <>
      <div className="cal-grid" role="group" aria-label={monthText+" 일정 달력"}>
        {week.map((label,i)=><span className="cal-week" key={label} aria-hidden="true" data-week={i}>{label}</span>)}
        {month.map((day,i)=>{
          const entries=byDay.get(day.date) ?? [];
          const event=entries.some(e=>e.event);
          const action=entries.some(e=>e.action);
          const current=day.date===today;
          const selected=day.date===date;
          const description=[caption(day.date),day.holiday,current?"오늘":"",action?"접수":"",event?"행사·일정":"",
            entries.length ? entries.length+"건" : ""].filter(Boolean).join(" ");
          return <button type="button" data-week={day.weekday%7} key={day.date} data-day={day.date}
            style={i===0?{gridColumnStart:(day.weekday%7)+1}:undefined}
            aria-current={current?"date":undefined} data-holiday={!!day.holiday} aria-label={description}
            aria-pressed={selected} disabled={day.date<today} tabIndex={selected?0:-1}
            onKeyDown={e=>onKey(e,day.date)} onClick={()=>change(day.date,false,true)}>
            <span>{day.dayOfMonth}</span>
            <span className="cal-marks" aria-hidden="true">{event && <i/>}{action && <i className="cal-action"/>}</span>
          </button>;
        })}
      </div>
      <div className="cal-key"><span><i/>행사·일정</span><span><i className="cal-action"/>접수 시작·마감</span></div>
      <section aria-label="선택한 날" className="cal-selected">
        <h3 aria-live="polite" aria-atomic="true">
          <span>{date===today && "오늘 · "}{caption(date)}</span>
          <small>{seoulDay(new Date(date)).holiday}</small>
          {selected.length>0 && <b aria-label={selected.length+"건"}>{selected.length}</b>}
        </h3>
        {selected.length ? selected.map(entryRow) : <p className="cal-empty">이날은 달력에 등록된 일정이 없어요.</p>}
      </section>
      {nextDay && <section className="cal-next" aria-label="다음 일정">
        <button type="button" onClick={()=>change(nextDay,true,true)}>다음 일정 · {caption(nextDay)} <span aria-hidden="true">›</span></button>
        {byDay.get(nextDay)!.map(entryRow)}
      </section>}
    </>}
  </div>;
}
