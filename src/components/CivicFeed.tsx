"use client";

import { useEffect, useState, type ReactNode } from "react";
import { combine, duringTerm, filterActivities, reviewed, type Feed } from "@/lib/civic-feed";
import { publication } from "@/lib/civic-publication";
import { invalidateJson, pollJson } from "@/lib/live/client-cache";
import { CivicPeople } from "./CivicPeople";
import { DAY_MS, seoulDay } from "@/lib/service-day";
import selection from "@/lib/civic.json";
import "./civic-feed.css";

const roles=["전체","오산시장","국회의원","시의회"];

function References({feed,today}:{feed:Feed;today:string}) {
  return <footer className="civic-references">
    <p>회의는 개최일, 보도와 영상은 게시일 기준입니다. 임시회의록은 교정 전이고 제안은 확정된 사업과 다를 수 있어요.</p>
    <p>{feed.checkedAt && <>{feed.checkedAt} 한국시간 목록 갱신 · </>}
      {duringTerm("오산시장",today) && <>시장 블로그 {feed.mayorRefreshed?"최신 목록":feed.items.some(i=>i.role==="오산시장" && publication(i))?"저장본":feed.checkedAt?"일시적으로 읽을 수 없음":"불러오는 중"} · </>}
      {duringTerm("국회의원",today) && <>의원 영상 {feed.refreshed?"최신 목록":"저장본"} · </>}
      시의회 보도 {feed.councilRefreshed?"최신 목록":"저장본"}<br/>
      회의록은 {reviewed}까지 확인한 선별 자료입니다. 저장본은 원문 수정·삭제가 늦게 반영될 수 있어요.</p>
    <details>
      <summary>공식 기록과 현역 의원 확인</summary>
      <a href="https://www.osan.go.kr/mayor/main.do" target="_blank" rel="noopener noreferrer">오산시 열린시장실 ↗</a>
      {duringTerm("오산시장",today) && <a href="https://www.osancouncil.go.kr/council/viewer/minutes/4120.do" target="_blank" rel="noopener noreferrer">민선 9기 조용호 시장 발언 ↗</a>}
      {duringTerm("국회의원",today) && <a href="https://ampos.nanet.go.kr/activityCongressDetail.do?congress_no=G1900002" target="_blank" rel="noopener noreferrer">제22대 오산시 차지호 의원 · 국회도서관 ↗</a>}
      <a href="https://www.osancouncil.go.kr/council/kr/member/name.do" target="_blank" rel="noopener noreferrer">오산시의회 현역 의원별 홈페이지·SNS ↗</a>
      <p>인물별 SNS에는 본인의 공개 글과 채널을 안내합니다. 발언 요약과 발의안은 오산시의회 기록을 바탕으로 정리했습니다.</p>
    </details>
  </footer>;
}

function useToday(){
  const [today,setToday]=useState(()=>seoulDay(new Date()).date);
  useEffect(()=>{
    const tick=()=>setToday(seoulDay(new Date()).date);
    const midnight=Date.parse(today+"T00:00:00+09:00")+DAY_MS;
    const timer=window.setTimeout(tick,Math.max(1,midnight-Date.now()+1));
    document.addEventListener("visibilitychange",tick);
    return ()=>{
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange",tick);
    };
  },[today]);
  return today;
}

export function CivicActivities({feed,feedback}:{feed:Feed;feedback?:ReactNode}) {
  const today=useToday();
  const [selected,setRole]=useState("전체");
  const role=duringTerm(selected,today) ? selected : "전체";
  const items=feed.items.filter(i=>duringTerm(i.role,today) && i.date<=today);
  const [filters,showFilters]=useState(false);
  const [topic,setTopic]=useState("");
  const [area,setArea]=useState("");
  const areas=[...new Set(items.flatMap(item=>item.areas ?? []))].sort();
  const district=areas.includes(area) ? area : "";
  const filtered=filterActivities(items,role,topic,district);
  const clear=()=>{setArea("");setTopic("");setRole("전체")};
  return <>
    <div className="civic-roles" role="group" aria-label="활동 주체">
      {roles.filter(r=>r==="전체" || duringTerm(r,today)).map(r=><button type="button" key={r} aria-pressed={role===r} onClick={()=>setRole(r)}>{r}</button>)}
    </div>
    <CivicPeople key={role} role={role} today={today} feed={feed} feedback={feedback} preferList={Boolean(topic||district)}>
      <div className="civic-topics" hidden={!filters} role="group" aria-label="주제와 지역">
        {["예산","교통","교육"].map(t=>
          <button key={t} type="button" aria-pressed={topic===t} onClick={()=>setTopic(topic===t?"":t)}>{t} 비교</button>)}
        {areas.length>0 && <select aria-label="원문에서 확인한 관련 동" value={district} onChange={e=>setArea(e.target.value)}>
          <option value="">지역 전체</option>
          {areas.map(a=><option key={a}>{a}</option>)}
        </select>}
      </div>
      <div className="civic-count">
        <span role="status">{[role==="시의회" ? "시의회 전체 활동" : role+" 활동",topic,district].filter(Boolean).join(" · ")} {filtered.length}건 · 최신순</span>
        <button type="button" className="civic-refine" aria-expanded={filters}
          onClick={()=>showFilters(value=>!value)}>주제·지역</button>
        {(topic||district||role!=="전체") && <button type="button" onClick={clear}>필터 해제</button>}
      </div>
      {!filtered.length && <p>선택한 조건으로 확인된 활동이 없어요.</p>}
      {filtered.map(i=>{
        const personal=publication(i);
        return <article key={i.url} className="today-row civic-story">
          <small><b>{personal && personal.owner.name+" "}{i.role}{i.also && " · "+i.also}</b> · {i.date}{i.time && " "+i.time} {i.meeting?"회의":"게시"}</small>
          <a href={i.url} className="civic-original" target="_blank" rel="noopener noreferrer">
            <strong>{i.title}{!personal && " ↗"}</strong>
            {personal && <span className="civic-origin">{personal.channel} 원문 ↗</span>}
          </a>
          {i.summary && <p>{i.summary}</p>}
          {!personal && <span>{i.stage} · {i.source}</span>}
          {i.relatedUrl && <a href={i.relatedUrl} target="_blank" rel="noopener noreferrer">{i.relatedLabel} ↗</a>}
        </article>;
      })}
      <References feed={feed} today={today}/>
    </CivicPeople>
  </>;
}

export function CivicFeed({titled=false}:{titled?:boolean}) {
  // The reviewed selection is usable even before the first response. Never
  // present the device's clock as the time a remote channel was checked.
  const [reviewedFeed]=useState<Feed>(()=>({
    items:combine([],seoulDay(new Date()).date,selection),
    checkedAt:"", refreshed:false, councilRefreshed:false,
  }));
  const [feed,setFeed]=useState(reviewedFeed);
  const [failed,setFailed]=useState(false);
  const [retry,setRetry]=useState(0);
  useEffect(()=>pollJson<Feed>("/api/civic-feed",30*60_000,value=>{
    if (!value || !Array.isArray(value.items)) {setFeed(reviewedFeed);setFailed(true);return}
    setFeed(value);
    setFailed(false);
  },60_000,result=>result.partial===true,result=>result.refreshAt ?? Infinity),[retry,reviewedFeed]);

  return <section className="civic-feed" aria-label="오산시장·국회의원·시의회 활동">
    {!titled && <h2>오산시장·국회의원·시의회 활동</h2>}
    <CivicActivities feed={feed} feedback={failed &&
      <div className="civic-retry" role="status">
        <span>새 글을 불러오지 못했어요.</span>
        <button type="button" onClick={()=>{setFailed(false);invalidateJson("/api/civic-feed");setRetry(n=>n+1)}}>다시 시도</button>
      </div>
    }/>
  </section>;
}
