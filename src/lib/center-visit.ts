import { civicPlaces } from "@/lib/map/civic-places";
import { checkedDay, seoulDay } from "@/lib/service-day";

export type CenterTerm = {
  start?:string|null; end?:string|null;
  place?:string; lat?:number|null; lon?:number|null;
};

export type Timetable = {
  samples?:boolean;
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
    inTerm:!!term.start && !!term.end && term.start<=date && date<=term.end,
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
    const slots=row.when.split(" / ").filter(slot=>weekday==="전체" ||
      slot.match(/^[월화수목금토일·]+/)?.[0].includes(weekday))
      .map(slot=>/\d\d?:\d\d/.test(slot) ? slot : [slot,"시간은 센터에 문의하세요."].filter(Boolean).join(" · "));
    return slots.length ? [{...row,slots}] : [];
  });
}
