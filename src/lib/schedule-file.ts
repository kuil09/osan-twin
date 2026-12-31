import { applicationTiming, type eventSessions, type ApplicationDates, type DatedNotice } from "@/lib/life-timing";
import { seoulDay } from "@/lib/service-day";

export type CalendarSlot = ReturnType<typeof eventSessions>[number];
type Schedule = ApplicationDates & DatedNotice & {
  id:string; title:string; summary:string; category?:string; place?:string; end?:string|null;
};
type Purpose = "schedule" | "opening" | "deadline";

const stamp=(ms:number)=>new Date(ms).toISOString().slice(0,19).replace(/[-:]/g,"")+"Z";
const escapeText=(value:string)=>value.replace(/[\\;,]/g,"\\$&").replace(/\r\n?|\n/g,"\\n");

// Calendar folding counts UTF-8 octets. Never cut a Korean syllable or
// write a continuation line with more than 75 bytes including its space.
function fold(line:string) {
  const bytes=new TextEncoder();
  let result="", length=0;
  for (const ch of line) {
    const width=bytes.encode(ch).length;
    if (length+width>75) {
      result+="\r\n ";
      length=1;
    }
    result+=ch;
    length+=width;
  }
  return result;
}

export function calendarFile(item:Schedule, day:string, purpose:Purpose, slot?:CalendarSlot) {
  const application=applicationTiming(item);
  const stated=item.event_at && /(?:Z|[+-]\d\d:\d\d)$/.test(item.event_at) ? Date.parse(item.event_at) : NaN;
  const timed=purpose==="deadline" ? application.at : purpose==="opening" ? application.opens :
    slot?.start ?? (Number.isFinite(stated) && seoulDay(new Date(stated)).date===day ? stated : null);
  const id=item.id+"-"+purpose+"-"+day+(slot?"-"+slot.time.replace(":",""):"");
  const action=purpose==="opening" ? (item.waiting ? " 시작" : " 신청 시작") :
    purpose==="deadline" ? (item.category?.includes("공연") ? " 예매 마감" : " 마감") :
    slot?.label ? " · "+slot.label : "";
  const dates=[];
  if (timed!=null) {
    dates.push("DTSTART:"+stamp(timed));
    if (slot?.end) dates.push("DTEND:"+stamp(slot.end));
  } else {
    // DTEND for an all-day event is exclusive.
    const end=purpose==="schedule" && item.end ? item.end : day;
    const after=new Date(Date.parse(end+"T00:00:00Z")+86400000);
    dates.push("DTSTART;VALUE=DATE:"+day.replaceAll("-",""),
      "DTEND;VALUE=DATE:"+after.toISOString().slice(0,10).replaceAll("-",""));
  }
  const lines=["BEGIN:VCALENDAR","VERSION:2.0","PRODID:-//Osan Twin//Local events//KO","BEGIN:VEVENT",
    "UID:"+escapeText(id)+"@osan-twin.vercel.app","DTSTAMP:"+stamp(Date.now()),...dates,
    "SUMMARY:"+escapeText(item.title+action),"LOCATION:"+escapeText(item.place||""),
    "DESCRIPTION:"+escapeText(item.summary),"END:VEVENT","END:VCALENDAR",""];
  return {filename:id+".ics",content:lines.map(fold).join("\r\n")};
}

export function addSchedule(item:Schedule,day:string,purpose:Purpose,slot?:CalendarSlot) {
  const file=calendarFile(item,day,purpose,slot);
  const link=document.createElement("a");
  link.download=file.filename;
  link.href=URL.createObjectURL(new Blob([file.content],{type:"text/calendar;charset=utf-8"}));
  link.click();
  window.setTimeout(()=>URL.revokeObjectURL(link.href),1000);
}
