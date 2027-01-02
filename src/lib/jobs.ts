/** KST dates. Date-only submissions deliberately have no invented closing hour. */
export type Job = {
  id:string;
  title:string;
  employer:string;
  category:"공공"|"교육·보육"|"민간";
  posted?:string;
  jobaba?:{date:string; checkedAt?:string; viaSearch:boolean; career?:string; education?:string};
  start:string;
  end:string;
  count?:number;
  place?:string;
  eligibility?:string;
  work?:string;
  pay?:string;
  schedule?:string;
  method?:string;
  instructions?:string;
  url:string;
  apply?:string;
  phone?:string;
};

export type JobFilter="전체"|"접수 예정"|Job["category"];
export type JobsCoverage = "complete" | "partial" | "unavailable";
export type CityJobs={
  items:Job[];checkedAt:string|null;partial:boolean;validUntil?:number;
  jobaba?:{date:string;mode:"api"|"export";enterprise?:JobsCoverage;government?:JobsCoverage;received?:number};
};
export const jobsArchiveDays=14;
export const cityHiring="https://www.osan.go.kr/portal/saeol/gosi/list.do?seCode=05&mId=0302040000";
export const cityNotice=(n:string,board="0302040000")=>
  "https://www.osan.go.kr/portal/saeol/gosi/view.do?notAncmtMgtNo="+n+"&mId="+board;

export function validWhen(value:string) {
  if(!/^20\d\d-\d\d-\d\d(?:T(?:[01]\d|2[0-3]):[0-5]\d)?$/.test(value))return false;
  const day=value.slice(0,10);
  return Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0,10)===day;
}

function instant(when:string,until=false) {
  return Date.parse(when.slice(0,10)+"T"+(when.slice(11)||"00:00")+":00+09:00")+
    (until && when.length===10 ? 86400000 : 0);
}

export function currentJobs(verified:Job[],additional:Job[],now:number) {
  const unique = new Map<string,Job>();
  for (const row of [...verified,...additional]) if (!unique.has(row.id)) unique.set(row.id,row);
  return Array.from(unique.values()).flatMap(job=>{
    if (![job.posted ?? job.jobaba?.date ?? "",job.start,job.end].every(validWhen) || /(취소|합격자|선발결과|전형결과|교육생|수강생)/.test(job.title.replace(/\s+/g,""))) return [];
    // An open tab, WebMCP or an old response can outlive server-side filtering.
    // API rows are day-specific. The dated export is usable for 14 Seoul days.
    if (job.jobaba) {
      const {date,checkedAt}=job.jobaba;
      if (!validWhen(date) || date.length!==10) return [];
      const start=instant(date);
      if (now<start || now>=start+(checkedAt?1:jobsArchiveDays)*86400000) return [];
    }
    const from=instant(job.start), to=instant(job.end,true);
    if (from>=to || now<instant(job.posted ?? job.jobaba!.date) || now>=to) return [];
    return [{job,upcoming:from>now,from,to}];
  }).sort((a,b)=>Number(a.upcoming)-Number(b.upcoming) || (a.upcoming ? a.from-b.from : a.to-b.to) ||
    (b.job.posted??b.job.start).localeCompare(a.job.posted??a.job.start) || a.job.title.localeCompare(b.job.title,"ko"));
}

export function jobDate(when:string) {
  return Number(when.slice(5,7))+"월 "+Number(when.slice(8,10))+"일"+(when.length>10?" "+when.slice(11):"");
}
