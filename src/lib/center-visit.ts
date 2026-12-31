import courses from "@/lib/community-courses.json";
import lessonDates from "@/lib/community-lessons.json";
import { civicPlaces } from "@/lib/map/civic-places";
import { checkedDay, seoulDay } from "@/lib/service-day";

export type CenterTerm = {
  start?:string|null; end?:string|null;
  period_parts?:Array<{start:string;end:string}>;
  place?:string; lat?:number|null; lon?:number|null;
};

export type Timetable = {
  samples?:boolean;
  courseContact?:{label:string;phone:string;codes:string[]};
  rows:{
    name:string; when:string; room:string; price?:number;
    venue?:{address:string;lat:number;lon:number};
    code?:string; first?:string; last?:string; tip?:string;
  }[];
};

// The organizer's office is not necessarily the classroom. Never substitute
// a nearby office for an unmatched point or for a separate teaching venue.
export function centerOffice(term:CenterTerm) {
  const name=term.place?.replace(/주민자치센터$/, "행정복지센터");
  const site=civicPlaces.find(([kind,title,,lon,lat])=>kind==="community_center" &&
    title===name && lon===term.lon && lat===term.lat);
  if (site) return {name:site[1],address:site[2],lon:site[3],lat:site[4]};
}

export function centerVisit(term:CenterTerm, date?:string) {
  if (!date || date.length!==10 || !checkedDay(date)) return;
  const day=seoulDay(new Date(date));
  return {
    date, weekday:day.name, holiday:day.holiday,
    label:day.month+"월 "+day.dayOfMonth+"일("+day.name+")",
    inTerm:!!term.start && !!term.end && term.start<=date && date<=term.end &&
      (!term.period_parts?.length || term.period_parts.some(p=>p.start<=date && date<=p.end)),
  };
}

// A weekday match is a timetable reference, never attendance confirmation.
// A split row can have a different time for each weekday.
export function centerRows(table:Timetable, choice:string, visit?:ReturnType<typeof centerVisit>) {
  const selected=choice==="선택일" ? visit : undefined;
  const weekday=selected?.weekday ?? choice;
  return table.rows.flatMap(row=>{
    if (selected && (!selected.inTerm || (row.first && row.first>selected.date) ||
        (row.last && row.last<selected.date))) return [];
    // A complete numbered plan takes priority over the recurring weekday.
    // Never apply a plan to a reused code in a different term.
    const plan=row.code && (lessonDates as Record<string,string[]>)[row.code];
    const lessons=plan && plan[0]===row.first && plan.at(-1)===row.last ? plan : undefined;
    const session=selected && lessons ? lessons.indexOf(selected.date)+1 : undefined;
    if (session===0) return [];
    const slots=row.when.split(" / ").filter(slot=>weekday==="전체" ||
      slot.match(/^[월화수목금토일·]+/)?.[0].includes(weekday))
      .map(slot=>/\d\d?:\d\d/.test(slot) ? slot : [slot,"시간은 센터에 문의하세요."].filter(Boolean).join(" · "));
    return slots.length ? [{...row,slots,lessons,session}] : [];
  });
}

export const timetables:Record<string,Timetable> = courses;

// A match means the date falls in the posted course period and the weekly
// timetable includes this weekday. A holiday never implies a class is held.
export function centerOverview<T extends CenterTerm & {id:string;dong?:string}>(terms:T[], date?:string) {
  const day=date && terms.length ? centerVisit(terms[0],date) : undefined;
  if (!day?.inTerm) return;
  const samples:string[]=[];
  let total=0;
  const counts=new Map<string,number>();
  for (const item of terms) {
    const table=timetables[item.id];
    if (!table) continue;
    if (table.samples && item.dong) samples.push(item.dong);
    const count=centerRows(table,"선택일",centerVisit(item,date)).length;
    counts.set(item.id,count);
    total+=count;
  }
  if (!counts.size) return;
  return {
    counts,total,day,
    caption:total
      ? day.weekday+"요일 시간표 · "+total+"개 반"
      : "수록된 시간표에 "+day.weekday+"요일 수업이 없어요.",
    holiday:day.holiday ? day.holiday+" 수업 여부는 센터에 확인하세요." : null,
    samples:samples.length ? "대표 강좌만 수록 · "+samples.join("·") : null,
  };
}

export const coursePortal = (code:string) =>
  "https://www.osanedu.go.kr/app/app0101/selectEdcDtls.do?edcCode="+code+"&edcTy=LFT";
