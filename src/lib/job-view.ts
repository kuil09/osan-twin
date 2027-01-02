import {DAY_MS, seoulDay} from "./service-day";
import type {CityJobs,currentJobs, Job} from "./jobs";
import {clayIcon} from "./clay-icons";

type Entry=ReturnType<typeof currentJobs>[number];

export function jobImage(job:Job) {
  if (/경비|보안/.test(job.title)) return clayIcon("report");
  if (/생산|용접|화장품|장비|공사|현장|설치|제작/.test(job.title)) return clayIcon("construction");
  if (/물류|화물|쇼핑몰/.test(job.title)) return clayIcon("shop");
  if (/시내버스/.test(job.title)) return clayIcon("bus");
  if (/미화/.test(job.title)) return clayIcon("trash");
  if (/조리|급식|주방/.test(job.title)) return clayIcon("restaurant");
  if (/하천|유지관리|시설보수|환경정비/.test(job.title)) return clayIcon("construction");
  if (/어린이집|유치원/.test(job.employer)) return clayIcon("welfare");
  if (/교사|교원|강사/.test(job.title)) return clayIcon("class");
  if (/대학교|학교/.test(job.employer)) return clayIcon("school");
  if (/대학생/.test(job.title)) return clayIcon("library");
  if (/홍익일자리/.test(job.title)) return clayIcon("community_center");
  return "/clay/briefcase.webp";
}

// Compare civil dates. The instant used by the API to retire a date-only
// notice is midnight the following day; never present that as its deadline.
export function jobTiming({job,upcoming}:Entry,today:string) {
  const when=upcoming?job.start:job.end;
  const date=when.slice(0,10);
  const days=(Date.parse(date)-Date.parse(today))/DAY_MS;
  const stamp=Number(date.slice(5,7))+"/"+Number(date.slice(8,10))+(when.length>10 ? " "+when.slice(11) : "");
  const label=upcoming ? (days===0?"오늘 접수 시작":days===1?"내일 접수 시작":"접수 예정")
    : days===0?"오늘 마감":days===1?"내일 마감":"D-"+days;
  return {date,days,stamp,label,stage:upcoming?"next":days<=1?"urgent":days<=3?"near":"open"};
}

export function deadlineWeek(rows:Entry[],today:string) {
  const counts=new Map<string,number>();
  for(const {job,upcoming} of rows) {
    if(upcoming)continue;
    const date=job.end.slice(0,10);
    counts.set(date,(counts.get(date)??0)+1);
  }
  const start=Date.parse(today+"T00:00:00+09:00");
  return Array.from({length:7},(_,index)=>{
    const {date,month,dayOfMonth,name}=seoulDay(new Date(start+DAY_MS*index));
    return {date,month,dayOfMonth,name,count:counts.get(date)??0};
  });
}

export function jobCheckedTime(iso?:string|null) {
  if (!iso || !Number.isFinite(Date.parse(iso))) return "";
  const {minute}=seoulDay(new Date(iso));
  return [Math.floor(minute/60),minute%60].map(v=>String(v).padStart(2,"0")).join(":");
}

// A private title search may be supplemented with older verified listings.
// Only make freshness claims about a category actually returned by Jobaba.
export function jobCoverage(data:CityJobs) {
  if (!data.partial) return "";
  const source=data.jobaba;
  if (source?.mode==="export") {
    return data.items.some(item=>item.jobaba)
      ? "잡아바 최신 목록을 받지 못해 이전 공고 중 마감 전인 것만 표시해요."
      : "지금은 잡아바 공고를 불러올 수 없어요.";
  }
  const gaps=[
    source?.enterprise && source.enterprise!=="complete" ? "민간" : "",
    source?.government && source.government!=="complete" ? "공공" : "",
  ].filter(Boolean);
  return gaps.length ? "잡아바 "+gaps.join("·")+" 채용은 일부 공고가 빠질 수 있어요." :
    "잡아바 최신 공고를 모두 불러오지 못했어요.";
}
