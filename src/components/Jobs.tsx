"use client";

import Image from "next/image";
import dynamic from "next/dynamic";
import {workplaceFor} from "@/lib/job-locations";
import {jobTiming,deadlineWeek,jobImage,jobCoverage,jobCheckedTime} from "@/lib/job-view";
import {useEffect,useState} from "react";
import {currentJobs,jobDate,cityHiring,type JobFilter,type CityJobs} from "@/lib/jobs";
import {verifiedJobs,jobsCheckedAt} from "@/lib/verified-jobs";
import {seoulDay} from "@/lib/service-day";
import {invalidateJson,pollJson} from "@/lib/live/client-cache";
import {useLocalClock} from "@/lib/use-local-clock";
import styles from "./jobs.module.css";

const WorkplaceMap=dynamic(()=>import("./WorkplaceMap"));
const external={target:"_blank",rel:"noopener noreferrer"};
type Row=ReturnType<typeof currentJobs>[number];
const filters:JobFilter[]=["전체","공공","교육·보육","민간","접수 예정"];

function JobRow({entry,today}:{entry:Row;today:string}) {
  const {job,upcoming}=entry;
  const spot=workplaceFor(job.id);
  const place=spot && job.jobaba ? spot.street+" · "+spot.name : job.place;
  const {stage,stamp,label}=jobTiming(entry,today);
  return <details className={styles.row} data-job={job.id}>
    <summary>
      <Image className={styles.icon} alt="" src={jobImage(job)} width={42} height={42} unoptimized/>
      <span className={styles.title}>
        <span>{job.jobaba && <em>잡아바</em>}{job.employer}</span>
        <b>{job.title}{job.count ? " · "+job.count+"명" : ""}</b>
      </span>
      <span className={styles.when} data-stage={stage}>
        <strong aria-label={label.startsWith("D-")?label.slice(2)+"일 뒤 마감":undefined}>{label}</strong>
        <time dateTime={upcoming?job.start:job.end}>{stamp}</time>
      </span>
      <span className={styles.conditions}>
        {job.pay && <b>{job.pay}</b>}
        {job.schedule && <span>{job.schedule}</span>}
        {job.jobaba?.career && <span>{job.jobaba.career}</span>}
        {job.jobaba && spot && <span>{spot.street}</span>}
        {job.method && <span>{job.method}</span>}
      </span>
      <span className={styles.arrow} aria-hidden="true">⌄</span>
    </summary>
    <div className={styles.info}>
      <dl>
        <dt>접수</dt>
        <dd>{jobDate(job.start)} ~ {jobDate(job.end)}
          {job.end.length===10 && <span className={styles.hint}>마감일의 접수 종료 시각은 기관에 문의하세요.</span>}
        </dd>
        {place && <><dt>근무지</dt><dd>{place}</dd></>}
        {job.work && <><dt>{job.jobaba?"직종":"근무"}</dt><dd>{job.work}</dd></>}
        {job.eligibility && <><dt>자격</dt><dd>{job.eligibility}</dd></>}
        {job.instructions && <><dt>제출</dt><dd>{job.instructions}</dd></>}
        {job.phone && <><dt>문의</dt><dd><a href={"tel:"+job.phone}>{job.phone}</a></dd></>}
      </dl>
      {job.jobaba?.viaSearch && <p className={styles.hint}>잡아바에서 {job.employer}의 공고를 선택하면 지원처를 확인할 수 있어요.</p>}
      <div className={styles.actions}>
        <a {...external} href={job.url}>{job.jobaba ? "잡아바에서 지원 방법 보기" : job.apply ? "오산시 공고" : job.url.startsWith("https://apply.jobaba.net/") ? "잡아바 접수 안내" : "채용 공고"} ↗</a>
        {job.apply && <a {...external} href={job.apply}>잡아바 신청 ↗</a>}
      </div>
      {job.jobaba ? <small>경기도일자리재단 잡아바 · {job.jobaba.date.replaceAll("-",".")} {job.jobaba.checkedAt?jobCheckedTime(job.jobaba.checkedAt)+" 조회":"기준"}</small> :
        job.posted && <small>{job.employer} · {job.posted.replaceAll("-",".")} 공고</small>}
    </div>
  </details>;
}

type Scope={regional:boolean;street:string;map:boolean};
type Selection={scope:Scope;setScope:(s:Scope)=>void;filter:JobFilter;change:(f:JobFilter)=>void;day:string;chooseDay:(date:string)=>void};

function DeadlineWeek({week,selected,choose}:{
  week:ReturnType<typeof deadlineWeek>;selected:string;choose:(date:string)=>void;
}) {
  const max=Math.max(...week.map(d=>d.count));
  if (!max) return null;
  return <section className={styles.week} aria-label="7일간 마감 일정">
    <div className={styles.legend}>
      <b>7일간 마감 일정</b>
      {selected ? <button type="button" onClick={()=>choose("")}>날짜 해제</button> :
        <span>{week.reduce((n,d)=>n+d.count,0)}건 · 날짜별 보기</span>}
    </div>
    <div className={styles.days}>
      {week.map(({date,month,name,dayOfMonth,count},i)=>
        <button key={date} type="button" disabled={!count} aria-pressed={date===selected}
          onClick={()=>choose(selected===date?"":date)}
          aria-label={month+"월 "+dayOfMonth+"일 "+name+"요일 마감 "+count+"건"}>
          <span>{i===0?"오늘":name}</span>
          <b>{i>0 && dayOfMonth===1?month+"/1":dayOfMonth}</b>
          <span className={styles.meter} aria-hidden="true">
            <span style={{height:(count/max*100)+"%"}}/>
          </span>
          <small>{count?count+"건":"–"}</small>
        </button>)}
    </div>
  </section>;
}

export function Jobs({filter,change,day,chooseDay,scope,setScope}:Selection) {
  const now=useLocalClock();
  const {date:today}=seoulDay(now);
  const [data,setMore]=useState<CityJobs>();
  const more=data?.validUntil && data.validUntil<=now.getTime() ? undefined : data;
  const [failed,setFailed]=useState(false);
  const [attempt,retry]=useState(0);
  useEffect(()=>pollJson<CityJobs>("/api/jobs",30*60_000,value=>{
    setMore(value && Array.isArray(value.items) ? value : undefined);
    setFailed(!value || !Array.isArray(value.items));
  },5*60_000,value=>!Array.isArray(value.items) || value.partial),[attempt]);
  const jobs=currentJobs(verifiedJobs,more?.items??[],now.getTime());
  const matches=(f:JobFilter,row:Row)=>f==="전체" || (f==="접수 예정" ? row.upcoming : row.job.category===f);
  const regional=jobs.filter(row=>row.job.jobaba);
  const all=scope.regional ? regional : jobs;
  const base=all.filter(row=>matches(filter,row));
  const located=base.filter(row=>workplaceFor(row.job.id));
  const street=located.some(row=>workplaceFor(row.job.id)?.street===scope.street) ? scope.street : "";
  const filtered=street ? located.filter(row=>workplaceFor(row.job.id)?.street===street) : base;
  const week=deadlineWeek(filtered,today);
  const selected=week.some(d=>d.date===day && d.count) ? day : "";
  const shown=selected ? filtered.filter(row=>!row.upcoming && row.job.end.startsWith(selected)) : filtered;
  const selectFilter=(next:JobFilter)=>{chooseDay("");change(next);setScope({...scope,street:""})};
  const toggleRegional=()=>{chooseDay("");change("전체");setScope({...scope,regional:!scope.regional,street:""})};
  return <section className={styles.board} aria-label="오산 일자리">
    <div className={styles.head}>
      <h2><Image src="/clay/briefcase.webp" width={34} height={34} alt="" unoptimized/>오산 일자리</h2>
      <button type="button" className={styles.mapBtn} aria-expanded={scope.map}
        onClick={()=>{chooseDay("");setScope({...scope,street:"",map:!scope.map})}}>
        <Image width={29} height={29} unoptimized alt="" src="/clay/foldmap.webp"/>
        {scope.map?"지도 접기":"근무지 지도"}
      </button>
    </div>
    {!more && !failed ? <div className={styles.sourceBar} role="status"><span>잡아바 채용 공고를 불러오고 있어요.</span></div> :
    (regional.length>0 || scope.regional) && <div className={styles.sourceBar}>
      <button type="button" aria-pressed={scope.regional} onClick={toggleRegional}>
        {scope.regional?"✓ ":""}잡아바 공고만 보기 <b>{regional.length}</b>
      </button>
      {more?.jobaba && regional.length>0 && <span>{more.jobaba.mode==="export" ?
        jobDate(more.jobaba.date)+" 기준" : (more.partial?"일부 ":"")+jobCheckedTime(more.checkedAt)+" 조회"}</span>}
    </div>}
    {more?.partial && <p className={styles.coverage} role="status">{jobCoverage(more)}</p>}
    {all.length>0 && <div className={styles.filters} role="group" aria-label="채용 공고 구분">
      {filters.map(f=>{
        const count=all.filter(row=>matches(f,row)).length;
        if(!count && f!==filter && f!=="전체")return null;
        return <button type="button" key={f} aria-pressed={f===filter} onClick={()=>selectFilter(f)}>
          {f} <b>{count}</b>
        </button>;
      })}
    </div>}
    {scope.map && <section className={styles.location} aria-label="근무지 지도">
      {located.length ? <>
        <WorkplaceMap ids={new Set(located.map(r=>r.job.id))} street={street}
          choose={value=>{chooseDay("");setScope({...scope,street:value})}}/>
        <div className={styles.legend}>
          {street ? <><b>{street} · {filtered.length}건</b>
            <button type="button" onClick={()=>{chooseDay("");setScope({...scope,street:""})}}>지역 해제</button></> :
            <span>근무지를 확인한 {located.length}건 · 도로명을 눌러 좁혀 보세요.</span>}
        </div></> : <p role="status">이 조건에서 근무지가 한 곳으로 확인된 공고는 없어요.</p>}
    </section>}
    {!scope.map && <DeadlineWeek week={week} selected={selected} choose={chooseDay}/>}
    {[false,true].map(planned=>{
      const entries=shown.filter(row=>row.upcoming===planned);
      if(!entries.length)return null;
      return <section key={String(planned)} aria-label={planned?"접수 예정":"접수 기간 중"}>
        <h3 aria-live="polite">{selected?jobDate(selected)+" 마감":planned?"접수 예정":"접수 중"} {entries.length}건
          {!selected && entries.length>1 && <small>{planned?"시작일순":"마감일순"}</small>}
        </h3>
        {entries.map(row=><JobRow entry={row} key={row.job.id} today={today}/>)}
      </section>;
    })}
    {!shown.length && jobs.length>0 && <p role="status">이 조건에 맞는 공고가 없어요. <button className={styles.retry} type="button" onClick={()=>{selectFilter("전체");setScope({regional:false,map:false,street:""})}}>전체 보기</button></p>}
    {!jobs.length && more && !more.partial && !failed && <p role="status">지금 안내할 수 있는 오산 지역 채용 공고가 없어요.</p>}
    {!jobs.length && !failed && more===undefined && <p role="status">오산 채용 공고를 불러오고 있어요.</p>}
    {failed && <p className={styles.failure} role="status">
      {jobs.length ? "잡아바 최신 공고를 모두 불러오지 못했어요." : "오산 채용 공고를 불러오지 못했어요."}{" "}
      <button className={styles.retry} type="button" onClick={()=>{invalidateJson("/api/jobs");setFailed(false);retry(i=>i+1)}}>다시 시도</button>
    </p>}
    <h3>다른 일자리 찾기</h3>
    <div className={styles.links}>
      <a {...external} href="https://www.work24.go.kr/">고용24 <span>채용정보 → 지역별 → 경기 오산시 ↗</span></a>
      <a {...external} href={cityHiring}>오산시청 <span>채용 공고 전체 ↗</span></a>
      <a {...external} href="https://gyeonggi.childcare.go.kr/ccef/job/JobOfferSlPL.jsp?flag=SlPL&signgu=41370&endYn=N">경기육아종합지원센터 <span>오산시 구인 중 ↗</span></a>
      <a href="#site-jobs-centre">오산일자리센터 <span>위치와 연락처 ›</span></a>
    </div>
    <p className={styles.footer}>공고별 접수처에서 서류를 제출하세요. 일정이나 자격은 기관의 최신 공고를 확인하세요.
      {jobs.some(e=>!e.job.jobaba) && <span>기관별 공고 대조 {jobsCheckedAt.replaceAll("-",".")}</span>}
      {regional.length>0 && <span>잡아바는 근무지가 오산시인 공고를 선별했어요. 채용이 끝나면 공고가 일찍 내려갈 수 있어요.</span>}
    </p>
  </section>;
}
