"use client";

import { useRef, type KeyboardEvent } from "react";
import Image from "next/image";
import { agendaFor, periodOrder, periodGroup, type PeriodGroup, formatRange, monthDays, monthStart, offsetDate, week,
  type AgendaEntry, type CalendarState } from "@/lib/event-calendar";
import { clayIcon, lifeIcon } from "@/lib/clay-icons";
import { exhibitionToday, courseTitle, isCourse } from "@/lib/life-timing";
import { seoulDay } from "@/lib/service-day";
import type { LifeItem, NearbyPayload } from "./HomeApp";
import { BulletinBoard } from "./BulletinBoard";
import "./event-calendar.css";

type Props = {
  state:CalendarState;
  items:LifeItem[];
  select:(date:string)=>void;
  selectGroup:(group:PeriodGroup)=>void;
  showPeriods:()=>void;
  open:(item:LifeItem)=>void;
  location:(item:LifeItem)=>string;
  regional?:NearbyPayload["events"];
};

function caption(day:string) {
  const d=seoulDay(new Date(day));
  return d.month+"월 "+d.dayOfMonth+"일 ("+d.name+")";
}

export default function EventCalendar({state,items,select,selectGroup,showPeriods,open,location,regional}:Props) {
  const panel=useRef<HTMLDivElement>(null);
  const now=new Date();
  const today=seoulDay(now).date;
  const date=state.date && state.date>today ? state.date : today;
  const view=state.view;
  const {byDay,days,first,after,notices,inquiries,periods,last}=agendaFor(items,date,now);
  const month=monthDays(first);
  const groups=[["all","전체"],["school","학교"],["class","강좌·행사"],["service","시설·교통"]] as const;
  const group=state.group??"all";
  const visible=periods.filter(item=>group==="all" || periodGroup(item)===group);
  const thisMonth=first===monthStart(today);
  // A period covering the selected month needn't be in progress today.
  const continuing=(item:LifeItem)=>thisMonth ? item.start!<=today : item.start!<first;
  const sections=[
    {caption:thisMonth?"이미 시작한 일정":"지난달부터 이어지는 일정",
      list:visible.filter(continuing).sort((a,b)=>periodOrder(a).localeCompare(periodOrder(b)))},
    {caption:thisMonth?"시작 예정":"이달에 시작",list:visible.filter(item=>!continuing(item))},
  ];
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
  function periodSummary(item:LifeItem) {
    const dates=formatRange(item,first.slice(0,4),today);
    const parts=item.period_parts;
    if (!parts?.length) {
      const restricted=/휴관|운영 중단|이용 중단|대관 중단|대여 중단|출입 제한/.test(item.title);
      return <span className="cal-line" data-tone={restricted ? "restricted" : undefined}>{item.category==="전시" ? "전시 · " : isCourse(item) && !item.course_months ? "수업 기간 · " : ""}{dates}</span>;
    }
    const lines=dates.split("\n");
    return <span className="period-dates">{parts.map((part,index)=>({
      part, line:lines[index], ended:part.end<today,
    })).sort((a,b)=>Number(a.ended)-Number(b.ended)).map(({part,line,ended})=>
      <span className="cal-line" key={part.start+part.label}
        data-tone={ended ? "ended" : part.restricted ? "restricted" : undefined}>{line}</span>
    )}</span>;
  }
  function row(item:LifeItem,labels:string[],action=false) {
    // The full street address remains available in the selected notice.
    const where=location(item).replace(/ \(경기도? 오산시 [^)]*\)/g,"");
    const period=view==="periods";
    const gallery=period && thisMonth && exhibitionToday(item,now);
    const [venue,...distance]=where.split(" · ");
    const redundant=venue && (item.title.includes(venue) ||
      venue.split(/,\s*/).every(place=>{
        const short=place.replace(/도서관$/, "").replace(/(초등|중|고등)학교$/,(_,type:string)=>type[0]);
        return short.length>=2 && item.title.includes(short);
      }));
    const subtitle=redundant ? distance.join(" · ") : where;
    return <button className="today-row cal-row" key={item.id} data-entry={item.id} type="button"
      onClick={event=>{event.currentTarget.focus({preventScroll:true});open(item)}}>
      <Image unoptimized alt="" width={32} height={32} src={clayIcon(lifeIcon(item))} />
      <span className="cal-content">
        {period ? periodSummary(item) : !!labels.length && <span className="cal-line" data-action={action}>{labels.join(" · ")}</span>}
        <strong>{item.event_booking && item.place ? item.place : period || view==="notices" ? courseTitle(item) : item.title}</strong>
        {(subtitle || gallery) && <small>{[subtitle,gallery].filter(Boolean).join(" · ")}</small>}
      </span>
      <span className="cal-arrow" aria-hidden="true">›</span>
    </button>;
  }
  function periodRows(list:LifeItem[]) {
    // A joint term shares dates but each administrative office is a separate
    // map target and has its own courses, fees, contact and notice.
    const terms = new Map<string,LifeItem[]>();
    const rows:LifeItem[][]=[];
    for(const item of list) {
      const key=item.community_term && [item.community_term,item.start,item.end].join("/");
      const group=key && terms.get(key);
      if(group) { group.push(item); continue; }
      const entries=[item];
      if(key) terms.set(key, entries);
      rows.push(entries);
    }
    return rows.map(entries=>{
      const firstEntry=entries[0];
      if(entries.length===1) return row(firstEntry,[]);
      const title="주민자치센터 문화강좌 · "+firstEntry.community_term;
      return <div className="cal-term" role="group" key={firstEntry.id} aria-label={title}>
        <span className="cal-line">{formatRange(firstEntry,first.slice(0,4),today)}</span>
        <strong>{title}</strong>
        <div className="cal-centers">
          {entries.map(item=><button key={item.id} data-entry={item.id} type="button" aria-label={item.dong+" 문화강좌 시간표"}
            onClick={event=>{event.currentTarget.focus({preventScroll:true});open(item)}}>
            {item.dong}<span aria-hidden="true">›</span>
          </button>)}
        </div>
      </div>;
    });
  }
  const entryRow=(e:AgendaEntry<LifeItem>)=>row(e.item,e.labels,e.action);
  if (view==="notices") return <div className="cal-body cal-notices" ref={panel}>
    {!!inquiries.length && <section aria-label="강좌 잔여 자리 문의">
      <h3>개강 전 남은 자리 문의</h3>
      {inquiries.map(item=>row(item,["수업 기간 · "+formatRange(item,today.slice(0,4),today)]))}
    </section>}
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
      <p className="cal-hint">사흘 이상 이어지는 일정이에요. 수업일과 쉬는 날은 상세에서 확인하세요.</p>
      {!!periods.length && <div className="cal-categories" role="group" aria-label="장기 행사 유형">
        {groups.map(([id,name])=>{
          const count=id==="all" ? periods.length : periods.filter(item=>periodGroup(item)===id).length;
          return <button type="button" key={id} aria-pressed={group===id} disabled={!count && group!==id}
            aria-label={name+" "+count+"건"} onClick={()=>selectGroup(id)}>{name}<small>{count}</small></button>;
        })}
      </div>}
      {sections.map(({caption,list})=>list.length ? <section className="cal-periods" key={caption}>
        <h4>{caption}<small>{list.length}건</small></h4>
        {periodRows(list)}
      </section> : null)}
      {!visible.length && <p className="cal-empty" role="status">{periods.length ?
        "이달에는 선택한 유형의 일정이 없어요. 전체를 눌러 다른 일정을 볼 수 있어요." :
        "이달에 걸친 장기 행사가 없어요."}</p>}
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
        {selected.length ? selected.map(entryRow) : <>
          <p className="cal-empty">이날은 달력에 등록된 일정이 없어요.</p>
          {!!periods.length && <button type="button" className="cal-explore" onClick={showPeriods}>
            {month[0].month}월 장기 행사 {periods.length}건 보기 <span aria-hidden="true">›</span>
          </button>}
        </>}
      </section>
      {nextDay && <section className="cal-next" aria-label="다음 일정">
        <button type="button" onClick={()=>change(nextDay,true,true)}>다음 일정 · {caption(nextDay)} <span aria-hidden="true">›</span></button>
        {byDay.get(nextDay)!.map(entryRow)}
      </section>}
    </>}
  </div>;
}
