import { seoulDay } from "@/lib/service-day";

export type Milestone = { day:string; booking?:boolean; label:string; title:string; summary:string; at?:string };
export type Session = { at:string; minutes?:number; label?:string };
export type Waitlist = { day:string; opens:string; closes:string };
export type DatedNotice = {
  enrollment?:string;
  community_term?:string;
  event_booking?:boolean;
  // One source and one listing. The outer dates only bound its visibility.
  period_parts?:{label:string; start:string; end:string; restricted?:boolean}[];
  sessions?:Session[];
  session_day?:string;
  waitlist?:Waitlist;
  waiting?:boolean;
  milestones?:Milestone[];
  event_label?:string;
  event_at?:string;
};

export type ApplicationDates = {
  apply_at?: string | null;
  apply_from?: string | null;
  deadline?: string | null;
  deadline_at?: string | null;
};

// A date with no published cutoff is valid through that date in Korea.
// A timestamp is used only if its Korean date agrees with the notice.
function confirmedTime(day:string|undefined, stamp?:string|null) {
  const ts = stamp && /(?:Z|[+-]\d\d:\d\d)$/.test(stamp) ? Date.parse(stamp) : NaN;
  return Number.isFinite(ts) && seoulDay(new Date(ts)).date === day ? ts : null;
}

function localTime(stamp:number|null) {
  return stamp == null ? "" : new Date(stamp + 9 * 3600000).toISOString().slice(11,16);
}

// An explicitly dated action can be outside a longer term, for example
// returning a loan after a library closure. Keep the source and facility ID.
export function onMilestone<T extends DatedNotice>(item:T, point:Milestone) {
  return {
    ...item, title:point.title, summary:point.summary, start:point.day, end:point.day,
    event_label:point.label, event_at:point.at, event_booking:point.booking, highlights:undefined, period_parts:undefined,
    sessions:undefined,session_day:undefined,waitlist:undefined,waiting:undefined,
    milestones:item.milestones?.filter(other=>other.day>point.day),
    apply_from:undefined,apply_at:undefined,deadline:undefined,deadline_at:undefined,
  } as T;
}

export function validMilestones(item:DatedNotice) {
  return (item.milestones??[]).filter(m=>{
    const time=Date.parse(m.day);
    return /^\d{4}-\d\d-\d\d$/.test(m.day) && Number.isFinite(time) && new Date(time).toISOString().startsWith(m.day)
      && (!m.at || confirmedTime(m.day,m.at)!==null) && m.title && m.label;
  }).sort((a,b)=>a.day.localeCompare(b.day));
}

export function milestoneTime(item:DatedNotice & {start?:string|null}) {
  return confirmedTime(item.start??undefined,item.event_at);
}
export function milestoneLabel(item:DatedNotice & {start?:string|null}) {
  const time=localTime(milestoneTime(item));
  return [item.event_label,time].filter(Boolean).join(" ");
}

// Only times qualified by their source and by a verified event day are
// offered for import. A session with unknown duration has no invented end.
export function eventSessions(item:DatedNotice & {start?:string|null;end?:string|null}, day=item.session_day) {
  const times=new Map<number, {day:string; start:number; end?:number; time:string; label?:string}>();
  if (!item.start) return [];
  for (const session of item.sessions??[]) {
    const start=Date.parse(session.at);
    if (!Number.isFinite(start)) continue;
    const date=seoulDay(new Date(start)).date;
    if ((day && date!==day) || date<item.start || date>(item.end||item.start) ||
      confirmedTime(date,session.at)===null || times.has(start)) continue;
    const minutes=session.minutes;
    const end=minutes && Number.isInteger(minutes) && minutes>0 && minutes<=1440 ? start+minutes*60000 : undefined;
    times.set(start,{day:date,start,end,time:localTime(start),label:session.label});
  }
  return [...times.values()].sort((a,b)=>a.start-b.start);
}

// One application can have a separately announced, one-day waiting list.
// Retain the original record for the map and period listing.
export function waitlistFor<T extends DatedNotice & ApplicationDates & {title:string;start?:string|null}>(item:T) {
  const slot=item.waitlist;
  if (!slot || !item.deadline || slot.day<=item.deadline || (item.start && slot.day>=item.start)) return;
  const opens=confirmedTime(slot.day,slot.opens), closes=confirmedTime(slot.day,slot.closes);
  if (opens==null || closes==null || closes<=opens) return;
  return {...item,waitlist:undefined,waiting:true,title:item.title+" 대기 신청",
    apply_from:slot.day,apply_at:slot.opens,deadline:slot.day,deadline_at:slot.closes};
}

export function currentApplication<T extends DatedNotice & ApplicationDates & {title:string;start?:string|null}>(item:T,now=new Date()):T {
  return item.waitlist && applicationTiming(item,now).expired ? waitlistFor(item) ?? item : item;
}

export function applicationTiming(item: ApplicationDates, now = new Date()) {
  const today = seoulDay(now).date;
  const end = item.deadline?.slice(0,10);
  const start = item.apply_from?.slice(0,10);
  const at = confirmedTime(end, item.deadline_at);
  const opens = confirmedTime(start, item.apply_at);
  const expired = at != null ? now.getTime() >= at : !!end && today > end;
  const upcoming = !expired && (opens != null ? now.getTime() < opens : !!start && today < start);
  return { expired, at, time:localTime(at), opening:localTime(opens), opens, upcoming };
}

type ChangeDates = {bid_closes_at?:string;visible_until?:string};

export function changeIsCurrent(item:ChangeDates, now=new Date()) {
  return (!item.bid_closes_at || Date.parse(item.bid_closes_at)>now.getTime()) &&
    (!item.visible_until || item.visible_until >= seoulDay(now).date);
}

type EventInfo = ApplicationDates & DatedNotice & ChangeDates & {
  highlights?: {day:string;label:string}[];
  title: string; category?: string; start?:string|null; end?:string|null; published_at?:string;
};

export function isApplication(source:EventInfo, now = new Date()) {
  const item=currentApplication(source,now);
  if (item.bid_closes_at || item.category?.includes("공연") || item.category?.includes("학사일정")) return false;
  if (/결과|선정자|합격자|신청\s*취소|접수\s*(?:종료|마감\s*완료)|모집\s*완료/.test(item.title)) return false;
  if (applicationTiming(item,now).expired) return false;
  const today=seoulDay(now).date;
  if (item.end && item.end < today) return false;
  if (item.deadline) return true;
  // No published closing time is not proof of open admission. After the
  // first class keep the event in notices without offering enrollment.
  if (item.start && item.start <= today) return false;
  return !!item.apply_from;
}

// Application opening and course dates come from different fields. A term
// can have several classes and does not imply daily attendance or open seats.
export function isCourse(item:{category?:string;start?:string|null}) {
  return !!item.start && /강좌|평생교육/.test(item.category??"");
}

export function courseTitle(item:{title:string;category?:string;start?:string|null}) {
  return isCourse(item) ? item.title.replace(/\s+(?:수강생|교육생)\s*모집(?:\s*공고)?\s*$/, "") : item.title;
}

export function periodLines(item:DatedNotice, today:string, format:(date:string)=>string) {
  return (item.period_parts??[]).map(({label,start,end})=>
    label+(end<today ? " 종료" : "")+" "+format(start)+" – "+format(end));
}

export function eventDates(source:EventInfo & {kind?:string}, now = new Date()) {
  const item=currentApplication(source,now);
  const show = item.category?.includes("공연");
  const day = (s?:string|null) => s?.slice(0,10).replaceAll("-", ".") || "";
  if (item.bid_closes_at) {
    const at=Date.parse(item.bid_closes_at);
    if (Number.isFinite(at)) return (at>now.getTime() ? "업체 입찰 마감 " : "업체 입찰 종료 ") +
      day(seoulDay(new Date(at)).date)+" "+localTime(at);
  }
  const period = item.session_day ? day(item.session_day) :
    [day(item.start),item.end!==item.start && day(item.end)].filter(Boolean).join(" ~ ");
  const when = item.community_term ? "운영 기간 " : item.kind === "business" && item.deadline ? "공고 " : show ? "공연 " : /수강생|교육생|강좌|교실|특강/.test(item.title) ? "수업 " : "";
  const action = item.waiting ? "대기 신청" : show ? "예매" : item.kind === "change" ? "의견" : "신청";
  const { expired, time, opening, upcoming } = applicationTiming(item,now);
  const start = day(item.apply_from) + (opening ? " "+opening : "");
  const range = item.apply_from && !expired ? start+" ~ " : "";
  const labels:string[]=[];
  if (item.waiting && !expired) labels.push("대기 신청 "+start+" ~ "+time);
  else if (item.deadline) labels.push(action + (expired ? " 마감됨 " : upcoming ? " 예정 " : range ? " " : " 마감 ") +
      range + day(item.deadline) + (time ? " " + time : ""));
  else if (item.apply_from && isApplication(item,now)) {
    labels.push(upcoming ? "신청 시작 "+start : start+"부터 신청 · 잔여 자리 문의");
  }
  const waiting=waitlistFor(item);
  if (waiting) {
    const slot=applicationTiming(waiting,now);
    labels.push("대기 신청 "+day(waiting.apply_from)+" "+slot.opening+" ~ "+slot.time);
  }
  if (item.period_parts?.length) labels.push(...periodLines(item,seoulDay(now).date,day));
  else if (period) labels.push(item.event_label ? period+" · "+milestoneLabel(item) : when+period);
  if (!period && item.highlights?.length) {
    const dates = new Map<string, Set<string>>();
    for (const point of item.highlights) {
      const group = dates.get(point.label) ?? new Set<string>();
      group.add(day(point.day));
      dates.set(point.label,group);
    }
    for (const [label,group] of dates) labels.push(label + " " + [...group].join(" · "));
  }
  if (!labels.length && item.published_at) labels.push(day(item.published_at)+" 게시");
  return labels.join("\n");
}

export function referenceLabel(url: string | null | undefined) {
  if (!url) return "자세한 안내";
  const {hostname, pathname, searchParams} = new URL(url);
  if (hostname.endsWith(".osancouncil.go.kr") || hostname === "osancouncil.go.kr") {
    return pathname.includes("/minutes/") ? "시의회 회의록" : "시의회 자료";
  }
  if (hostname==="www.k-apt.go.kr" && pathname==="/bid/bidDetail.do") return "공동주택 입찰 공고";
  if (hostname.endsWith(".eum.go.kr") || hostname === "eum.go.kr") {
    if (searchParams.get("seq") === "626159") return "지정 고시·총괄도";
    if (searchParams.get("seq") === "626161") return "세부 지형도면 열람";
    return "토지이음 고시";
  }
  if (hostname.endsWith(".gg.go.kr")) return "경기도 고시";
  if (hostname.endsWith(".osan.go.kr")) return pathname.includes("/gosi/") ? "오산시 공고" : "오산시 사업 안내";
  return "관련 자료 읽기";
}
