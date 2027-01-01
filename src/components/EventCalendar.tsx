"use client";

import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import Image from "next/image";
import { agendaFor, formerAction, periodDetail, includesPeriodDay, periodOrder, periodGroup, type PeriodGroup, formatRange, monthDays, monthStart, offsetDate, week,
  type AgendaEntry, type CalendarState } from "@/lib/event-calendar";
import { clayIcon, lifeIcon } from "@/lib/clay-icons";
import { exhibitionToday, periodVisit, courseTitle, isCourse } from "@/lib/life-timing";
import { centerOverview } from "@/lib/center-visit";
import offices from "@/lib/map/municipal-offices.json";
import { seoulDay } from "@/lib/service-day";
import type { LifeItem, NearbyPayload } from "./HomeApp";
import { SafetyResources } from "./SafetyResources";
import { applicationListing } from "./ApplicationList";
import { BulletinBoard } from "./BulletinBoard";
import "./event-calendar.css";
export { CalendarArticle } from "./CalendarArticle";

type Props = {
  safetyEnabled?:boolean;
  state:CalendarState;
  items:LifeItem[];
  select:(state:CalendarState)=>void;
  linkedEntry?:string;
  showPeriods:(date:string)=>void;
  showApplications:()=>void;
  open:(item:LifeItem,day?:string,alternative?:CalendarState)=>void;
  location:(item:LifeItem)=>string;
  regional?:NearbyPayload["events"];
};

// The council recorded a plan, not a start date. Keep this guidance
// separate from courses, registration, map badges and calendar counts.
function PreparingCenter() {
  const office=offices.find(o=>o.name==="신장2동 행정복지센터");
  if(!office) return null;
  return <details className="cal-preparing">
    <summary>신장2동 문화강좌 개강 준비 안내</summary>
    <p>신장2동은 신청사 개청에 맞춰 강좌를 준비한다고 밝혔어요. 모집 일정은 동 공지에서 확인하세요.</p>
    <div>
      <a href={office.noticeUrl} target="_blank" rel="noreferrer">신장2동 공지 ↗</a>
      <a href={"tel:"+office.phone}>시청 대표 {office.phone}</a>
    </div>
  </details>;
}

function caption(day:string) {
  const d=seoulDay(new Date(day));
  return d.month+"월 "+d.dayOfMonth+"일 ("+d.name+")";
}

export default function EventCalendar({safetyEnabled,state,items,select,linkedEntry,showPeriods,showApplications,open,location,regional}:Props) {
  const panel=useRef<HTMLDivElement>(null);
  const [feedback,setFeedback]=useState<{view:CalendarState["view"];date:string;text:string;
    previous?:{id:string;state:CalendarState}}>();
  const now=new Date();
  const today=seoulDay(now).date;
  const wanted=state.date && state.date>today ? state.date : today;
  const view=state.view;
  const initial=agendaFor(items,wanted,now);
  const latest=monthStart(initial.last)>monthStart(today,1)?monthStart(initial.last):monthStart(today,1);
  const date=monthStart(wanted)>latest ? today : wanted;
  const {byDay,days,first,after,notices,inquiries,applications,periods:monthly}=date===wanted ? initial : agendaFor(items,date,now);
  const bulletins=view==="notices" ? notices.filter(item=>!applicationListing(item,now)) : [];
  const month=monthDays(first);
  const oneDay=view==="periods" && state.periodDay && state.date===date;
  const overlapping=monthly.filter(item=>includesPeriodDay(item,date));
  const periods=oneDay ? overlapping : monthly;
  const groups=[["all","전체"],["school","학교"],["class","강좌·행사"],["service","시설·교통"]] as const;
  const requested=state.group??"all";
  const group=requested==="all" || periods.some(item=>periodGroup(item)===requested) ? requested : "all";
  const unavailableGroup=requested!==group ? groups.find(([id])=>id===requested)?.[1] : undefined;
  const visible=periods.filter(item=>group==="all" || periodGroup(item)===group);
  const thisMonth=first===monthStart(today);
  // A period covering the selected month needn't be in progress today.
  const continuing=(item:LifeItem)=>thisMonth ? item.start!<=today : item.start!<first;
  const sections=oneDay ? [
    {caption:caption(date)+" · 장기 일정",list:visible.slice().sort((a,b)=>periodOrder(a).localeCompare(periodOrder(b)))},
  ] : [
    {caption:thisMonth?"이미 시작한 일정":"지난달부터 이어지는 일정",
      list:visible.filter(continuing).sort((a,b)=>periodOrder(a).localeCompare(periodOrder(b)))},
    {caption:thisMonth?"시작 예정":"이달에 시작",list:visible.filter(item=>!continuing(item))},
  ];
  const selected=byDay.get(date) ?? [];
  const next=days.filter(day=>day>date);
  const nextDay=next[0];
  const monthText=first.slice(0,4)+"년 "+month[0].month+"월";
  // Resolve shared links against the same live day or period as a normal
  // tap. Only ongoing periods can follow a date change, with an explanation.
  const linked=linkedEntry ? (view==="month"
    ? (!state.date || state.date===date ? selected.find(e=>e.item.id===linkedEntry)?.item : undefined)
    : view==="periods"
      ? visible.find(row=>row.id===linkedEntry && periodDetail(row,state,today))
      : [...applications,...notices,...inquiries].find(row=>row.id===linkedEntry)) : undefined;
  useEffect(()=>{
    if (!linkedEntry) {
      if (view==="periods" && state.periodDay && state.date!==date) {
        setFeedback({view,date,text:"선택한 날이 지났거나 일정이 없어 이달 전체를 보여드려요."});
        select({...state,date,periodDay:false});
      } else if (view==="month" && state.date && state.date<today) {
        setFeedback({view,date,text:"선택한 날짜가 지나 오늘 일정을 보여드려요."});
        select({...state,date,periodDay:true});
      } else if (view==="periods" && state.date && monthStart(state.date)<monthStart(today)) {
        // A whole-month URL is parsed as its first day. Keep the current
        // month valid even when that particular day has already passed.
        setFeedback({view,date,text:"선택한 달이 지나 이번 달의 장기 행사를 보여드려요."});
        select({...state,date,periodDay:false});
      } else if (wanted!==date && view!=="notices") {
        setFeedback({view,date,text:"아직 그달의 일정이 없어 이번 달을 보여드려요."});
        select({...state,date});
      }
      return;
    }
    if (!linked) {
      setFeedback({view,date,text:"이 일정은 끝났거나 변경됐어요. 현재 목록을 확인하세요.",
        previous:{id:linkedEntry,state}});
      select({...state,date,periodDay:oneDay});
      return;
    }
    const frame=requestAnimationFrame(()=>{
      const button=Array.from(panel.current?.querySelectorAll<HTMLButtonElement>("button[data-entry]") ?? [])
        .find(b=>b.dataset.entry===linkedEntry && (!b.dataset.occurrence || b.dataset.occurrence===date));
      // Older shared application links still open directly. On Back the
      // shortcut is now the nearest equivalent focus target in this view.
      const target=button ?? (view==="notices" ? panel.current?.querySelector<HTMLButtonElement>(".cal-apply-link") : undefined);
      target?.scrollIntoView({block:"center",behavior:"instant"});
      target?.focus({preventScroll:true});
      open(linked,view==="month" ? date : undefined);
    });
    return ()=>cancelAnimationFrame(frame);
  },[linkedEntry,linked,open,view,date,wanted,today,select,state,oneDay]);
  const previous=feedback?.previous;
  const alternative=previous && formerAction(items.find(row=>row.id===previous.id),previous.state,now);
  const feedbackLine=feedback?.view===view && feedback.date===date && (alternative ?
    <div className="cal-hint">
      <div role="status"><b>{alternative.title}</b><br/>{alternative.message}</div>
      <div className="calendar-copy">
        <button type="button" onClick={()=>open(alternative.next.item,undefined,alternative.next.state)}>
          {alternative.next.label}
        </button>
      </div>
    </div> : <p role="status" className="cal-hint">{feedback.text}</p>);
  const upcomingCenters=view==="periods" && !oneDay && (group==="all" || group==="class") ?
    items.filter(item=>item.community_term && item.start?.slice(0,7)===after.slice(0,7)) : [];
  const change=(target:string, focus=false, reveal=false, filter?:PeriodGroup)=>{
    const day=target<today ? today : target;
    if (monthStart(day)>latest) return;
    setFeedback(undefined);
    select({...state,date:day,periodDay:view==="month" && (reveal || focus) ? true : undefined,...(filter && {group:filter})});
    const node=panel.current?.closest<HTMLElement>(".detail-sheet");
    if (node) node.scrollTop=0;
    if (filter==="class") requestAnimationFrame(()=>{
      const term=panel.current?.querySelector<HTMLElement>(".cal-term");
      term?.scrollIntoView({block:"center"});
      term?.focus({preventScroll:true});
    });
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
    })).filter(({part})=>!oneDay || (part.start<=date && part.end>=date)).sort((a,b)=>Number(a.ended)-Number(b.ended)).map(({part,line,ended})=>
      <span className="cal-line" key={part.start+part.label}
        data-tone={ended ? "ended" : part.restricted ? "restricted" : undefined}>{line}</span>
    )}</span>;
  }
  function row(item:LifeItem,labels:string[],action=false,occurrence?:string) {
    // The full street address remains available in the selected notice.
    const where=location(item).replace(/ \(경기도? 오산시 [^)]*\)/g,"");
    const period=view==="periods";
    const gallery=period && (oneDay || thisMonth) && exhibitionToday(item,now,oneDay ? date : undefined);
    const special=oneDay ? periodVisit(item,date) : undefined;
    const [venue,...distance]=where.split(" · ");
    const redundant=venue && (item.title.includes(venue) ||
      venue.split(/,\s*/).every(place=>{
        const short=place.replace(/도서관$/, "").replace(/(초등|중|고등)학교$/,(_,type:string)=>type[0]);
        return short.length>=2 && item.title.includes(short);
      }));
    const subtitle=redundant ? distance.join(" · ") : where;
    return <button className="today-row cal-row" key={item.id} data-entry={item.id} data-occurrence={occurrence} type="button"
      onClick={event=>{event.currentTarget.focus({preventScroll:true});open(item,occurrence)}}>
      <Image unoptimized alt="" width={32} height={32} src={clayIcon(lifeIcon(item))} />
      <span className="cal-content">
        {period ? (!special?.closed && periodSummary(item)) : !!labels.length && <span className="cal-line" data-action={action}>{labels.join(" · ")}</span>}
        <strong>{item.event_booking && item.place ? item.place : period || view==="notices" ? courseTitle(item) : item.title}</strong>
        {special && <span className="cal-special" data-closed={special.closed}>{special.text}</span>}
        {gallery && <span className="cal-special" data-closed={/휴관|종료/.test(gallery)}>{gallery}</span>}
        {subtitle && <small>{subtitle}</small>}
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
      const key=item.community_term && [item.community_term,item.start,item.period_parts?.[0]?.end ?? item.end].join("/");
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
      const visit=oneDay ? centerOverview(entries,date) : undefined;
      const common=entries.find(entry=>!entry.period_parts?.length) ?? firstEntry;
      const extras=new Map<string,{label:string;id:string;days:string[]}>();
      if (!visit) for (const item of entries) for (const part of item.period_parts??[]) {
        if (part.start!==part.end || part.start<=(common.end??"") || part.start<first || part.start<today || part.start>=after) continue;
        const key=item.id+"/"+part.label;
        const extra=extras.get(key) ?? {label:item.dong+" "+part.label,id:item.id,days:[]};
        extra.days.push(part.start);
        extras.set(key,extra);
      }
      const showOffice=firstEntry.community_term==="2027년 1기" && !entries.some(item=>item.dong==="신장2동");
      return <div className="cal-term" role="group" tabIndex={-1} key={firstEntry.id} aria-label={title}>
        <span className="cal-line">{formatRange(common,first.slice(0,4),today)}</span>
        <strong>{title}</strong>
        {Array.from(extras,([key,{label,id,days}])=><div className="cal-extra-days" key={key}>
          <span>{label} 추가 수업</span>
          {days.map(day=><button type="button" key={day} aria-label={label+" · "+caption(day)+" 추가 수업"}
            onClick={()=>{
              select({...state,date:day,periodDay:true,group});
              requestAnimationFrame(()=>{
                const entry=panel.current?.querySelector<HTMLButtonElement>('[data-entry="'+id+'"]');
                entry?.scrollIntoView({block:"center"});
                entry?.focus({preventScroll:true});
              });
            }}>{caption(day)} ›</button>)}
        </div>)}
        {visit && <div className="cal-term-day">
          {visit.holiday && <span className="cal-special">{visit.holiday}</span>}
          <span>{visit.caption}</span>
          {visit.samples && <small>{visit.samples}</small>}
        </div>}
        <div className="cal-centers">
          {entries.map(item=>{
            const count=visit?.counts.get(item.id);
            const hint=visit?.total && count!=null ? (count ? count+"개 반" : "해당 반 없음") : "";
            return <button key={item.id} data-entry={item.id} type="button"
              aria-label={item.dong+" 문화강좌 시간표"+(hint ? " · "+hint : "")}
              onClick={event=>{event.currentTarget.focus({preventScroll:true});open(item)}}>
              <span>{item.dong}{hint && <small>{hint}</small>}</span>
              <span aria-hidden="true">›</span>
            </button>;
          })}
        </div>
        {showOffice && <PreparingCenter/>}
      </div>;
    });
  }
  const entryRow=(e:AgendaEntry<LifeItem>)=>row(e.item,e.labels,e.action,e.day);
  if (view==="notices") return <div className="cal-body cal-notices" ref={panel}>
    {feedbackLine}
    <button className="cal-jump cal-apply-link" data-entry="apply" type="button"
      onClick={event=>{event.currentTarget.focus({preventScroll:true});showApplications()}}>
      일자리·지원에서 모집과 신청 일정 보기 <span aria-hidden="true">›</span>
    </button>
    {!!bulletins.length && <>
      <h3>동네 공지</h3>
      {bulletins.map(item=>row(item,[item.published_at ? item.published_at.slice(0,10).replaceAll("-",".")+" 게시" : ""].filter(Boolean)))}
    </>}
    <SafetyResources enabled={safetyEnabled}/>
    <BulletinBoard today={today} items={items} regional={regional}/>
  </div>;
  return <div className="cal-body" ref={panel}>
    <div className="cal-month">
      <button type="button" aria-label="이전 달" disabled={first<=monthStart(today)} onClick={()=>change(monthStart(first,-1))}>‹</button>
      <h3 aria-live="polite">{monthText}</h3>
      <button type="button" aria-label="다음 달" disabled={first>=latest} onClick={()=>change(after)}>›</button>
      <button type="button" className="cal-today" onClick={()=>change(today)}>{view==="periods"?"이번 달":"오늘"}</button>
    </div>
    {feedbackLine}
    {view==="periods" ? <section aria-label={monthText+" 장기 행사와 운영 기간"}>
      {state.periodDay!=null && state.date===date && <div className="period-scope" role="group" aria-label="장기 행사 기간">
        <button type="button" aria-pressed={!!oneDay} onClick={()=>select({...state,periodDay:true})}>
          {month[0].month}월 {Number(date.slice(-2))}일 포함 <small>{overlapping.length}</small>
        </button>
        <button type="button" aria-pressed={!oneDay} onClick={()=>select({...state,periodDay:false})}>
          {month[0].month}월 전체 <small>{monthly.length}</small>
        </button>
      </div>}
      {oneDay ? <p className="period-guide">수업 요일과 휴관일은 일정마다 달라요.</p>
        : <p className="cal-hint">사흘 이상 이어지는 일정 · 수업일과 휴관일은 상세에서 확인하세요.</p>}
      {!!upcomingCenters.length && <button className="cal-jump" type="button" onClick={()=>change(after,false,false,"class")}>
        {Number(after.slice(5,7))}월 개강 · {upcomingCenters.length}개 동 문화강좌 보기 <span aria-hidden="true">›</span>
      </button>}
      {!!periods.length && <div className="cal-categories" role="group" aria-label="장기 행사 유형">
        {groups.map(([id,name])=>{
          const count=id==="all" ? periods.length : periods.filter(item=>periodGroup(item)===id).length;
          return <button type="button" key={id} aria-pressed={group===id} disabled={!count && group!==id}
            aria-label={name+" "+count+"건"} onClick={()=>{setFeedback(undefined);select({...state,group:id})}}>{name}<small>{count}</small></button>;
        })}
      </div>}
      {unavailableGroup && periods.length>0 && <p className="cal-filter-note" role="status">
        {oneDay ? caption(date)+"에는" : month[0].month+"월에는"} {unavailableGroup} 일정이 없어 전체를 보여드려요.
      </p>}
      {sections.map(({caption,list})=>list.length ? <section className="cal-periods" key={caption} aria-label={oneDay ? caption : undefined}>
        {!oneDay && <h4>{caption}<small>{list.length}건</small></h4>}
        {periodRows(list)}
      </section> : null)}
      {!visible.length && <p className="cal-empty" role="status">{oneDay ? "이날을 포함한 장기 일정이 없어요." : "이달에 걸친 장기 행사가 없어요."}</p>}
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
        <div className="cal-date-head">
          <h3 aria-live="polite" aria-atomic="true">
            <span>{date===today && "오늘 · "}{caption(date)}</span>
            {selected.length>0 && <b aria-label={selected.length+"건"}>{selected.length}</b>}
            <small>{seoulDay(new Date(date)).holiday}</small>
          </h3>
          {!!overlapping.length && <button type="button" className="cal-explore" onClick={()=>showPeriods(date)}
            aria-label={caption(date)+" 포함 · 장기 행사 "+overlapping.length+"건"}>
            장기 행사 <b>{overlapping.length}</b><span aria-hidden="true">›</span>
          </button>}
        </div>
        {selected.length ? selected.map(entryRow) : <p className="cal-empty">이날의 개별 일정은 없어요.</p>}
      </section>
      {nextDay && <section className="cal-next" aria-label="다음 일정">
        <button type="button" onClick={()=>change(nextDay,true,true)}>다음 일정 · {caption(nextDay)} <span aria-hidden="true">›</span></button>
        {byDay.get(nextDay)!.map(entryRow)}
      </section>}
    </>}
  </div>;
}
