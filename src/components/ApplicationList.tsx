import type { ReactNode } from "react";
import type { LifeItem } from "./HomeApp";
import { applicationCaption, formatRange } from "@/lib/event-calendar";
import { applicationTiming, courseTitle, currentApplication, eventDates, isApplication, isCourse } from "@/lib/life-timing";
import { seoulDay } from "@/lib/service-day";

function validDay(day:string) {
  const ms=Date.parse(day);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0,10)===day;
}

// An inconsistent date may still be a useful notice, but must never
// advertise active registration or suppress its original calendar link.
export function applicationListing(source:LifeItem,now:Date) {
  const item=currentApplication(source,now);
  if (!isApplication(item,now)) return;
  const {apply_from:from,deadline:due,start,end}=item;
  if ([from,due,start,end].some(day=>day && !validDay(day)) ||
      (from && due && from>due) || (start && end && start>end)) return;
  const {opens,at}=applicationTiming(item,now);
  if ((item.apply_at && opens==null) || (item.deadline_at && at==null) ||
      (opens!=null && at!=null && opens>at)) return;
  return item;
}

export function ApplicationList({items,now,location,open,icon}:{
  items:LifeItem[];now:Date;icon:(item:LifeItem)=>ReactNode;
  location:(item:LifeItem)=>string;open:(item:LifeItem,linked:boolean)=>void;
}) {
  const today=seoulDay(now).date;
  const seen=new Set<string>();
  const rows=items.flatMap(source=>{
    if (seen.has(source.id)) return [];
    seen.add(source.id);
    const item=applicationListing(source,now);
    if (!item) return [];
    const timing=applicationTiming(item,now);
    const period=applicationCaption(item,now);
    const course=isCourse(item) && !!item.apply_from && !item.deadline && !timing.upcoming;
    // A published deadline alone says nothing about when registration begins.
    const datesKnown=item.apply_from && item.deadline;
    const status=timing.upcoming ? "접수 예정" : datesKnown ? "접수 중" : "신청 문의";
    const date=timing.upcoming ? item.apply_from : item.deadline || item.start;
    const at=timing.upcoming ? timing.opens : timing.at;
    const when=course ? "잔여 자리 문의 · 수업 기간 "+formatRange(item,today.slice(0,4),today)
      : period || eventDates(item,now);
    return [{item,status,when,linked:course || !!period,date:date || "9999",at:at ?? Number.MAX_SAFE_INTEGER}];
  }).sort((a,b)=>a.date.localeCompare(b.date) || a.at-b.at);
  if (!rows.length) return <p className="small muted">지금 안내할 모집 일정이 없어요.</p>;
  return (["접수 중","접수 예정","신청 문의"] as const).map(status=>{
    const matching=rows.filter(row=>row.status===status);
    return matching.length ? <section key={status} aria-label={status}>
      <h3 className="application-heading">참여 모집 <span>{status} {matching.length}건</span></h3>
      {matching.map(({item,when,linked})=>
        <button type="button" key={item.id} data-entry={item.id} className="today-row story-row"
          onClick={event=>{event.currentTarget.focus({preventScroll:true});open(item,linked)}}>
          {icon(item)}<strong>{courseTitle(item)}</strong>
          {when && <span className="date-lines application-date">{when}</span>}
          {location(item) && <span className="small muted">{location(item)}</span>}
        </button>)}
    </section> : null;
  });
}
