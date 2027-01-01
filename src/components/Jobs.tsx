"use client";

import {useEffect,useState} from "react";
import {currentJobs,jobDate,cityHiring,type JobFilter,type CityJobs} from "@/lib/jobs";
import {verifiedJobs,jobsCheckedAt} from "@/lib/verified-jobs";
import {seoulDay} from "@/lib/service-day";
import {pollJson} from "@/lib/live/client-cache";
import {useLocalClock} from "@/lib/use-local-clock";
import styles from "./jobs.module.css";

const external={target:"_blank",rel:"noopener noreferrer"};
type Row=ReturnType<typeof currentJobs>[number];
const filters:JobFilter[]=["전체","공공","교육·보육","민간","접수 예정"];

function JobRow({entry,today}:{entry:Row;today:string}) {
  const {job,upcoming}=entry;
  const endsToday=today===job.end.slice(0,10);
  const when=upcoming ? jobDate(job.start)+"부터" :
    endsToday ? "오늘"+(job.end.length>10?" "+job.end.slice(11):"")+" 마감" : jobDate(job.end)+" 마감";
  return <details className={styles.row} data-job={job.id}>
    <summary>
      <span className={styles.top}>
        <span>{job.employer}</span>
        <strong data-stage={upcoming?"next":endsToday?"today":"open"}>{when}</strong>
      </span>
      <span className={styles.title}>
        <b>{job.title}{job.count ? " · "+job.count+"명" : ""}</b>
        <span className={styles.arrow} aria-hidden="true">⌄</span>
      </span>
      {(job.pay || job.method) && <span className={styles.conditions}>{[job.pay,job.method].filter(Boolean).join(" · ")}</span>}
    </summary>
    <div className={styles.info}>
      <dl>
        <dt>접수</dt>
        <dd>{jobDate(job.start)} ~ {jobDate(job.end)}
          {job.end.length===10 && <span className={styles.hint}>마감일의 접수 종료 시각은 기관에 문의하세요.</span>}
        </dd>
        {job.place && <><dt>근무지</dt><dd>{job.place}</dd></>}
        {job.work && <><dt>근무</dt><dd>{job.work}</dd></>}
        {job.eligibility && <><dt>자격</dt><dd>{job.eligibility}</dd></>}
        {job.instructions && <><dt>제출</dt><dd>{job.instructions}</dd></>}
        {job.phone && <><dt>문의</dt><dd><a href={"tel:"+job.phone}>{job.phone}</a></dd></>}
      </dl>
      <div className={styles.actions}>
        <a {...external} href={job.url}>{job.apply ? "오산시 공고" : job.url.startsWith("https://apply.jobaba.net/") ? "잡아바 접수 안내" : "채용 공고"} ↗</a>
        {job.apply && <a {...external} href={job.apply}>잡아바 신청 ↗</a>}
      </div>
      <small>{job.employer} · {job.posted.replaceAll("-",".")} 공고</small>
    </div>
  </details>;
}

export function Jobs({filter,change}:{filter:JobFilter;change:(f:JobFilter)=>void}) {
  const now=useLocalClock();
  const today=seoulDay(now).date;
  const [more,setMore]=useState<CityJobs>();
  const [failed,setFailed]=useState(false);
  const [attempt,retry]=useState(0);
  useEffect(()=>pollJson<CityJobs>("/api/jobs",30*60_000,value=>{
    if(value && Array.isArray(value.items))setMore(value);
    setFailed(!value || !Array.isArray(value.items) || value.partial);
  },5*60_000,value=>value.partial),[attempt]);
  const jobs=currentJobs(verifiedJobs,more?.items??[],now.getTime());
  const matches=(f:JobFilter,row:Row)=>f==="전체" || (f==="접수 예정" ? row.upcoming : row.job.category===f);
  const shown=jobs.filter(row=>matches(filter,row));
  return <section className={styles.board} aria-label="오산 일자리">
    <h2>오산 일자리</h2>
    {jobs.length>0 && <div className={styles.filters} role="group" aria-label="채용 공고 구분">
      {filters.map(f=>{
        const count=jobs.filter(row=>matches(f,row)).length;
        if(!count && f!==filter && f!=="전체")return null;
        return <button type="button" key={f} aria-pressed={f===filter} onClick={()=>change(f)}>
          {f} <b>{count}</b>
        </button>;
      })}
    </div>}
    {filter==="전체" && <a className={styles.companies} {...external}
      href="https://job.gg.go.kr/empmn/enterpriseEmployListNew.do?srchLegalCd=4137">
      오산시 민간기업 채용 <span>잡아바에서 더 보기 ↗</span>
    </a>}
    {[false,true].map(planned=>{
      const entries=shown.filter(row=>row.upcoming===planned);
      if(!entries.length)return null;
      return <section key={String(planned)} aria-label={planned?"접수 예정":"접수 기간 중"}>
        <h3>{planned?"접수 예정":"접수 기간 중"}<small>{planned?"시작일순":"마감일순"}</small></h3>
        {entries.map(row=><JobRow entry={row} key={row.job.id} today={today}/>)}
      </section>;
    })}
    {!shown.length && jobs.length>0 && <p role="status">이 조건에 맞는 공고가 없어요. <button className={styles.retry} type="button" onClick={()=>change("전체")}>전체 보기</button></p>}
    {!jobs.length && more && !failed && <p role="status">지금 안내할 수 있는 오산 지역 채용 공고가 없어요.</p>}
    {!jobs.length && !failed && more===undefined && <p role="status">시청 채용 공고를 확인하고 있어요.</p>}
    {failed && <p className={styles.failure} role="status">
      {jobs.length ? "시청의 새 공고를 모두 불러오지 못했어요." : "시청 채용 공고를 불러오지 못했어요."}{" "}
      <button className={styles.retry} type="button" onClick={()=>{setFailed(false);retry(i=>i+1)}}>다시 시도</button>
    </p>}
    <h3>다른 일자리 찾기</h3>
    <div className={styles.links}>
      {today>="2026-12-22" && today<="2027-04-30" && <a {...external} href="https://job.gg.go.kr/empmn/jobEntDtl.do?seq=14920">씨에스코리아 <span>외국인 생산직 채용 ↗</span></a>}
      <a {...external} href="https://www.work24.go.kr/">고용24 <span>채용정보 → 지역별 → 경기 오산시 ↗</span></a>
      <a {...external} href={cityHiring}>오산시청 <span>채용 공고 전체 ↗</span></a>
      <a {...external} href="https://gyeonggi.childcare.go.kr/ccef/job/JobOfferSlPL.jsp?flag=SlPL&signgu=41370&endYn=N">경기육아종합지원센터 <span>오산시 구인 중 ↗</span></a>
      <a href="#site-jobs-centre">오산일자리센터 <span>위치와 연락처 ›</span></a>
    </div>
    <p className={styles.footer}>공고별 접수처에서 서류를 제출하세요. 일정이나 자격은 기관의 최신 공고를 확인하세요.
      {jobs.some(e=>verifiedJobs.includes(e.job)) && <span>기관별 공고 대조 {jobsCheckedAt.replaceAll("-",".")}</span>}
      {more?.checkedAt && <span>오산시청 게시판 조회 {seoulDay(new Date(more.checkedAt)).date.replaceAll("-",".")}</span>}
    </p>
  </section>;
}
