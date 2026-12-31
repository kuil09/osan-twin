import { lastCourseMonth, isCourse, isApplication, periodLines, applicationTiming, eventSessions, waitlistFor, onMilestone, validMilestones, milestoneLabel, type DatedNotice, type ApplicationDates } from "./life-timing";
import { DAY_MS, seoulDay } from "./service-day";

export type CalendarItem = ApplicationDates & DatedNotice & {
  id:string; title:string; kind:string; category?:string;
  start?:string|null; end?:string|null; published_at?:string;
  highlights?:{day:string;label:string}[];
};

export type CalendarView = "month" | "periods" | "notices";
export type PeriodGroup = "all" | "school" | "class" | "service";
export type CalendarState = { view: CalendarView; date?:string; group?:PeriodGroup; periodDay?:boolean };

export function periodGroup(item:CalendarItem):PeriodGroup {
  if(/학교|가정통신문|학사일정/.test(item.category??""))return "school";
  if(item.category==="전시" || /강좌|교육|돌봄|공연|축제|행사/.test(item.category??""))return "class";
  return "service";
}
export type AgendaEntry<T> = { item:T; day:string; labels:string[]; action:boolean; event:boolean; priority:number };
export const week = ["일","월","화","수","목","금","토"];

function dateOnly(raw?:string|null) {
  if (!raw || !/^\d{4}-\d\d-\d\d$/.test(raw)) return "";
  const ms=Date.parse(raw);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0,10)===raw ? raw : "";
}

// Membership in the published span is not a promise that the venue is
// open. Never fill gaps between named periods or infer a final class date.
export function includesPeriodDay(item:CalendarItem, day:string) {
  if (!dateOnly(day) || !dateOnly(item.start) || item.start! > day) return false;
  if (lastCourseMonth(item)) return day === item.start;
  if (!dateOnly(item.end) || item.end! < day) return false;
  return !item.period_parts?.length || item.period_parts.some(p =>
    !!dateOnly(p.start) && !!dateOnly(p.end) && p.start<=day && day<=p.end);
}

export function offsetDate(day:string,delta:number) {
  return new Date(Date.parse(day)+delta*DAY_MS).toISOString().slice(0,10);
}
export function monthStart(day:string, delta=0) {
  const d=new Date(day);
  d.setUTCMonth(d.getUTCMonth()+delta,1);
  return d.toISOString().slice(0,10);
}
export function monthDays(day:string) {
  const first=monthStart(day);
  const total=(Date.parse(monthStart(day,1))-Date.parse(first))/DAY_MS;
  return Array.from({length:total},(_,i)=>seoulDay(new Date(Date.parse(first)+i*DAY_MS)));
}

export function formatRange(item:CalendarItem, currentYear:string, today=seoulDay(new Date()).date) {
  const short=(value:string)=> {
    const d=seoulDay(new Date(value));
    return (value.slice(0,4)===currentYear ? "" : value.slice(0,4)+".")+d.month+"."+d.dayOfMonth+(item.period_parts?.length ? "" : "("+d.name+")");
  };
  const start=dateOnly(item.start),end=dateOnly(item.end);
  if ((item.start && !start) || (item.end && !end) || (start && end && start>end)) return "";
  if (item.period_parts?.length) {
    return periodLines(item,today,short).join("\n");
  }
  if (!start) return end ? short(end)+"까지" : "";
  if (lastCourseMonth(item)) return short(start)+" 개강 · "+item.course_months+"개월 과정";
  if (!end) return short(start)+"부터";
  return short(start)+(start!==end ? " – "+short(end) : "");
}

// Put month-only courses after dates within the same month, without
// providing a made-up day to the detail panel or calendar export.
export const periodOrder=(item:CalendarItem)=>item.end || (lastCourseMonth(item)+"~");

// Only the application window is known. Keep its original record for the
// detail link, without treating the intervening days as event dates.
export function applicationCaption(item:CalendarItem,now:Date):string {
  if (item.kind!=="event" || item.start || item.end || item.highlights?.length || item.milestones?.length) return "";
  const from=dateOnly(item.apply_from), due=dateOnly(item.deadline);
  if (!from || !due || from>due) return "";
  const today=seoulDay(now).date;
  const {upcoming,expired,opening,time}=applicationTiming(item,now);
  if (upcoming || expired || (item.published_at && item.published_at>today) ||
      (item.apply_at && !opening) || (item.deadline_at && !time) || !isApplication(item,now)) return "";
  const close=time ? " "+time : "";
  if (due===today) return "접수 기간 · 오늘"+close+" 마감";
  const short=(day:string)=>day.split("-").slice(from.slice(0,4)===due.slice(0,4)?1:0).map(Number).join(".");
  return "접수 기간 · "+short(from)+(opening ? " "+opening : "")+" – "+short(due)+close;
}

// Event days are explicit, independent of application and posting dates.
// Never fill a whole term with assumed sessions, even on weekdays.
export function agendaFor<T extends CalendarItem>(items:T[], date:string, now:Date) {
  const today=seoulDay(now).date;
  const first=monthStart(date), after=monthStart(first,1);
  const periods:T[]=[], applications:T[]=[], inquiries:T[]=[], notices:T[]=[];
  const byDay=new Map<string,AgendaEntry<T>[]>();
  const seen=new Set<string>();
  let last=today;
  for (const item of items) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    const start=dateOnly(item.start), end=dateOnly(item.end);
    const from=dateOnly(item.apply_from), due=dateOnly(item.deadline);
    const timed=applicationTiming(item,now);
    const booking=item.category?.includes("공연");
    const action=booking ? "예매" : item.kind==="change" ? "의견" : "신청";
    const through=lastCourseMonth(item);
    const long=!!(start && end && Date.parse(end)-Date.parse(start)>=2*DAY_MS);
    if ((item.start && !start) || (item.end && !end) || (start && end && start>end) ||
      (item.apply_from && !from) || (item.deadline && !due) || (from && due && from>due) ||
      (item.apply_at && timed.opens==null) || (item.deadline_at && timed.at==null) ||
      (timed.opens!=null && timed.at!=null && timed.opens>timed.at)) {
      notices.push(item);
      continue;
    }

    const points=item.highlights?.filter(point=>dateOnly(point.day)) ?? [];

    const add=(day:string,label:string,priority:number,origin:T=item)=>{
      if (!day || day<today) return;
      last=day>last?day:last;
      const list=byDay.get(day) ?? [];
      const existing=list.find(e=>e.item.id===item.id);
      const entry=existing ?? {item:origin,day,labels:[] as string[],action:false,event:false,priority};
      if (!existing) list.push(entry);
      if (!entry.labels.includes(label)) entry.labels.push(label);
      entry.action ||= priority<2;
      entry.event ||= priority>=2;
      entry.priority=Math.min(priority,entry.priority);
      byDay.set(day,list);
    };
    const standby=waitlistFor(item);
    if (standby) {
      const slot=applicationTiming(standby,now);
      if (!slot.expired) add(standby.deadline, "대기 신청 "+slot.opening+"–"+slot.time,0,standby);
    }
    const actions=validMilestones(item);
    for (const point of actions) {
      const dated=onMilestone(item,point);
      add(point.day,milestoneLabel(dated),point.booking ? 1 : 2,dated);
    }
    if ((end && end<today) || (!end && start && start<today && !due && through<today.slice(0,7))) continue;
    if (!start && !end && !from && !due && !points.length && !actions.length) { notices.push(item); continue; }
    if (applicationCaption(item,now)) applications.push(item);
    if (!timed.expired) {
      if (from) add(from,action+" 시작"+(timed.opening?" "+timed.opening:""),1);
      if (due) add(due,action+" 마감"+(timed.time?" "+timed.time:""),0);
    }
    // A course may open registration this month and begin in the next.
    // Keep a way to ask the operator without presuming seats or a deadline.
    if (isCourse(item) && from && !due && !timed.upcoming && isApplication(item,now)) {
      inquiries.push(item);
    }
    if (through) {
      if (through>last.slice(0,7)) last=through+"-01";
      if (start<after && through>=first.slice(0,7)) periods.push(item);
      add(start,"개강",2);
    } else if (long) {
      if (end>last) last=end;
      if (start<after && end>=first) periods.push(item);
    } else if (start) {
      const label=item.event_label ? milestoneLabel(item) : booking ? "공연" : item.category?.includes("학사일정") ? "학사일정" :
        !end ? "시작" : "행사";
      for (const day of end && end!==start ? [start,end] : [start]) {
        const slots=eventSessions(item,day);
        if (!slots.length) {
          add(day,label,item.event_booking ? 1 : 2);
          continue;
        }
        const times=slots.map(slot=>[slot.label,slot.time].filter(Boolean).join(" ")).join(" · ");
        add(day,(booking ? "공연 " : "")+times,2,{...item,session_day:day});
      }
    } else if (end) add(end,"종료",2);
    // Hand-verified exceptions (a library closure, for example) can fall
    // inside a longer period. No inferred dates from a notice title.
    for (const point of points) {
      const day=dateOnly(point.day);
      if (day && day>=start && (!end || day<=end)) add(day,point.label,2,{...item,highlight_day:day});
    }
    // An open-ended application may have started earlier and have no
    // event date. Keep its announcement accessible without inventing a day.
    if (!start && !end && !due && from && from<today && !points.length) notices.push(item);
  }
  for (const list of byDay.values()) list.sort((a,b)=>a.priority-b.priority);
  const days=[...byDay.keys()].sort();
  periods.sort((a,b)=>Number(a.start!>today)-Number(b.start!>today) ||
    (a.start!>today?a.start!:periodOrder(a)).localeCompare(b.start!>today?b.start!:periodOrder(b)));
  applications.sort((a,b)=>a.deadline!.localeCompare(b.deadline!) ||
    (applicationTiming(a,now).at ?? Number.MAX_SAFE_INTEGER)-(applicationTiming(b,now).at ?? Number.MAX_SAFE_INTEGER));
  inquiries.sort((a,b)=>a.start!.localeCompare(b.start!));
  return {byDay, days, periods, applications, inquiries, notices, last, first, after, today};
}
