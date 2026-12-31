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

type Detail<T> = {
  state?:CalendarState;
  message?:string;
  next?:{label:string; item:T; state:CalendarState};
};

// A period may outlive the date someone shared. Only move a selection
// within the same published period. Never promote a gap to a visit day.
export function periodDetail(item:CalendarItem, selection:CalendarState, today:string) {
  // An empty group can fall back to all entries in the list. Its original
  // filter would make a copied link fail as soon as that group gained a row.
  const state=selection.group && selection.group!=="all" && selection.group!==periodGroup(item)
    ? {...selection,group:periodGroup(item)} : selection;
  const day=state.date ?? today;
  const first=item.start?.slice(0,7);
  const last=item.end?.slice(0,7) || lastCourseMonth(item);
  if (!first || !last || day.slice(0,7)<first || day.slice(0,7)>last ||
      (state.periodDay && !includesPeriodDay(item,day))) return;
  if (state.periodDay ? day>=today : day.slice(0,7)>=today.slice(0,7)) return {state};
  if (item.end ? item.end<today : last<today.slice(0,7)) return;
  const visit=!!state.periodDay && includesPeriodDay(item,today);
  return {
    state:{...state,date:today,periodDay:visit},
    message:visit ? "선택한 날짜가 지나 오늘 일정을 보여드려요." :
      state.periodDay ? "선택한 날짜가 지나 이번 달의 전체 운영 기간을 보여드려요." :
        "선택한 달이 지나 이번 달 일정을 보여드려요.",
  };
}

// Resolve the source again at the instant of sharing. One notice can
// produce a registration deadline, a waitlist and a course with the same
// id. A replacement for an expired action always requires an explicit tap.
export function calendarDetail<T extends CalendarItem>(source:T,item:T,state:CalendarState,now:Date):Detail<T> {
  const today=seoulDay(now).date;
  const day=state.date ?? today;
  const agenda=agendaFor([source],day<today ? today : day,now);
  const unavailable={message:"일정이 끝났거나 변경됐어요. 목록에서 최신 안내를 확인하세요."};
  if (item.id!==source.id) return unavailable;
  if (state.view==="periods") {
    if (!agenda.periods.length) return unavailable;
    return periodDetail(source,state,today) ?? unavailable;
  }
  const notice=agenda.notices.length || agenda.inquiries.length || agenda.applications.length;
  const match=agenda.byDay.get(day)?.some(e=>
    !!e.item.waiting===!!item.waiting && e.item.highlight_day===item.highlight_day &&
    e.item.session_day===item.session_day && e.item.event_label===item.event_label);
  if (state.view==="month" ? match : notice) return {state};
  if (item.event_label || item.session_day || item.highlight_day) return unavailable;

  const expired=applicationTiming(item,now).expired;
  const message=expired ? item.waiting ? "대기 신청이 마감됐어요." : item.waitlist ? "본접수가 마감됐어요." : item.category?.includes("공연") ? "예매가 마감됐어요." : "신청이 마감됐어요." :
    state.view==="notices" && isCourse(item) && item.start && item.start<=today ? "수업이 시작되어 잔여 자리 문의 안내가 끝났어요." :
    item.apply_from===day && day<today ? "접수 시작일이 지났어요." :
    "선택한 일정이 지났거나 변경됐어요.";
  const waiting=waitlistFor(source);
  if (!item.waiting && expired && waiting && agenda.byDay.get(waiting.deadline)?.some(e=>e.item.waiting)) {
    return {message,next:{label:"대기 신청 일정 보기",item:waiting,state:{view:"month",date:waiting.deadline,periodDay:true}}};
  }
  if (state.view!=="notices" && (agenda.applications.length || agenda.inquiries.length)) {
    const label=agenda.inquiries.length ? "잔여 자리 문의 보기" : "현재 접수 안내 보기";
    return {message,next:{label,item:source,state:{view:"notices"}}};
  }
  const start=source.start && source.start>today ? source.start : today;
  if (agendaFor([source],start,now).periods.length) {
    return {message,next:{label:"전체 일정 보기",item:source,state:{view:"periods",date:start,group:periodGroup(source)}}};
  }
  return {message};
}

// A recipient might first open a link after a cutoff. Offer a new action
// only if the old URL really referred to registration for this same notice.
export function formerAction<T extends CalendarItem>(source:T|undefined,state:CalendarState,now:Date) {
  if (!source || state.view==="periods") return;
  const today=seoulDay(now).date;
  const day=state.view==="month" ? state.date : source.apply_from;
  if (!day || !dateOnly(day) || day>today) return;
  const opening=state.view==="notices" ? applicationTiming(source,now).opens : null;
  const past=agendaFor([source],day,new Date(opening ?? day+"T00:00:00+09:00"));
  const original=state.view==="month"
    ? past.byDay.get(day)?.find(e=>e.action)?.item
    : past.inquiries[0] ?? past.applications[0];
  if (!original) return;
  const {message,next}=calendarDetail(source,original,state,now);
  if (message && next) return {message,next,title:original.title};
}
