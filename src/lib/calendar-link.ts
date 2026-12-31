import type { CalendarState, CalendarView, PeriodGroup } from "./event-calendar";

// Public schedules only. Keep home, distance, selected shops, raw URLs and
// any other history payload out of fragments and clipboard strings.
const publicId=/^[a-z0-9][a-z0-9_-]{0,99}$/;
const groups:PeriodGroup[]=["all","class","service","school"];

function dateOnly(day:string) {
  return /^20\d\d-(0[1-9]|1[0-2])-[0-3]\d$/.test(day) && Number.isFinite(Date.parse(day)) &&
    new Date(day).toISOString().slice(0,10)===day;
}

export function calendarHash(view:CalendarView) {
  return view==="month" ? "#calendar" : "#calendar/"+view;
}

export function calendarPath(state:CalendarState,today:string,entry?:string) {
  const base=calendarHash(state.view);
  const id=entry && publicId.test(entry) ? "/"+entry : "";
  if (state.view==="notices") return base+id;
  const day=state.date && dateOnly(state.date) && state.date>today ? state.date : today;
  if (state.view==="month") return day===today && !id ? base : base+"/day/"+day+id;
  const month=day.slice(0,7);
  const group=state.group && groups.includes(state.group) ? state.group : "all";
  if (!state.periodDay && !id && month===today.slice(0,7) && group==="all") return base;
  return base+"/"+(state.periodDay ? day : month)+(group==="all" && !id ? "" : "/"+group)+id;
}

type PublicCalendar = CalendarState & {entry?:string};

export function calendarRoute(hash:string):PublicCalendar|undefined {
  if(hash==="#calendar")return {view:"month"};
  if(hash==="#calendar/periods")return {view:"periods"};
  if(hash==="#calendar/notices")return {view:"notices"};
  if(!hash.startsWith("#calendar/") || hash.length>160)return;
  const pieces=hash.split("/");
  const [,route,stamp,filter,entry]=pieces;
  if (route==="notices" && pieces.length===3 && publicId.test(stamp))return {view:"notices",entry:stamp};
  if (route==="day" && dateOnly(stamp) &&
      (pieces.length===3 || (pieces.length===4 && publicId.test(filter)))) {
    return {view:"month",date:stamp,periodDay:true,...(filter && {entry:filter})};
  }
  const group=groups.find(name=>name===filter);
  const periodDay=dateOnly(stamp);
  if (route==="periods" && (periodDay || dateOnly(stamp+"-01")) &&
      (pieces.length===3 || (group && (pieces.length===4 || (pieces.length===5 && publicId.test(entry)))))) {
    return {view:"periods",...(periodDay ? {date:stamp,periodDay:true} : {date:stamp+"-01"}),...(group && {group}),...(entry && {entry})};
  }
}

export function calendarView(hash:string) {
  return calendarRoute(hash)?.view;
}
