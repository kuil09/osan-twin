"use client";

import { useEffect, useState } from "react";
import { duringTerm, filterActivities, reviewed, type Feed } from "@/lib/civic-feed";

function Channels({ today }: { today: string }) {
  return <details className="small">
    <summary>공식 채널과 현역 의원 확인</summary>
    <p>{reviewed} 확인 · 아래는 활동 목록과 별개인 외부 채널입니다.</p>
    <p><a href="https://www.osan.go.kr/mayor/main.do" target="_blank" rel="noopener noreferrer">오산시 열린시장실 ↗</a>
      {duringTerm("오산시장",today) && <> · <a href="https://www.osancouncil.go.kr/council/viewer/minutes/4120.do" target="_blank" rel="noopener noreferrer">민선 9기 조용호 시장 발언 ↗</a></>}</p>
    {duringTerm("국회의원",today) && <p><a href="https://ampos.nanet.go.kr/activityCongressDetail.do?congress_no=G1900002" target="_blank" rel="noopener noreferrer">제22대 오산시 차지호 의원 · 국회도서관 ↗</a>
      {" · "}<a href="https://www.youtube.com/@future_chajiho" target="_blank" rel="noopener noreferrer">의원 유튜브 ↗</a></p>}
    <p><a href="https://www.osancouncil.go.kr/council/kr/member/name.do" target="_blank" rel="noopener noreferrer">오산시의회 현역 의원별 홈페이지·SNS ↗</a></p>
    <p>시의회 {" "}
      <a href="https://www.youtube.com/@osancouncil" target="_blank" rel="noopener noreferrer">유튜브 ↗</a>{" · "}
      <a href="https://www.facebook.com/osancouncil0415/" target="_blank" rel="noopener noreferrer">페이스북 ↗</a>{" · "}
      <a href="https://www.instagram.com/osan_council/" target="_blank" rel="noopener noreferrer">인스타그램 ↗</a>
    </p>
  </details>;
}

export function CivicActivities({feed}: {feed: Feed}) {
  const [role,setRole]=useState("전체");
  const [topic,setTopic]=useState("");
  const [area,setArea]=useState("");
  const filtered=filterActivities(feed.items,role,topic,area);
  const areas=[...new Set(feed.items.flatMap(item=>item.areas ?? []))].sort();
  return <>
    <p className="small muted">회의는 개최일, 보도와 영상은 게시일 기준입니다. 임시회의록은 교정 전이며 발언과 제안은 달라질 수 있어요.</p>
    {["전체","오산시장","국회의원","시의회"].map(r=>
      <button type="button" key={r} className={role===r?"chip-btn on":"chip-btn"} aria-pressed={role===r} onClick={()=>setRole(r)}>{r}</button>)}
    <div>
      {["예산","교통","교육"].map(t=>
        <button key={t} type="button" className={topic===t?"chip-btn on":"chip-btn"} aria-pressed={topic===t}
          onClick={()=>{setRole("전체");setTopic(topic===t?"":t)}}>{t} 비교</button>)}
      {areas.length>0 && <select className="chip-btn" aria-label="원문에서 확인한 관련 동" value={area} onChange={e=>setArea(e.target.value)}>
        <option value="">지역 전체</option>
        {areas.map(a=><option key={a}>{a}</option>)}
      </select>}
      {(topic||area) && <button type="button" className="chip-btn" onClick={()=>{setArea("");setTopic("")}}>필터 해제</button>}
    </div>
    <p className="small muted">{feed.checkedAt} 한국시간 조회 · 의원 영상 {feed.refreshed?"목록 연결":"저장본"} · 시의회 보도 {feed.councilRefreshed?"목록 연결":"저장본"}<br/>
      회의록·시장 활동은 {reviewed}까지 확인한 선별 자료입니다. 저장본은 원문 수정·삭제가 늦게 반영될 수 있어요.</p>
    <Channels today={feed.checkedAt.slice(0,10)} />
    {!filtered.length && <p>해당 조건으로 확인된 활동이 없어요.</p>}
    {filtered.map(i=>
      <article key={i.url} className="today-row">
        <small>{i.role}{i.also && " · "+i.also} · {i.date}{i.time && " "+i.time} {i.meeting?"회의":"게시"}</small>
        <strong>{i.title}</strong>
        <span className="small">{i.stage}{i.summary && " · "+i.summary}</span>
        <a href={i.url} className="small" target="_blank" rel="noopener noreferrer">{i.source} ↗</a>
        {i.relatedUrl && <a href={i.relatedUrl} className="small" target="_blank" rel="noopener noreferrer">{i.relatedLabel} ↗</a>}
      </article>)}
  </>;
}

export function CivicFeed(){
  const [open,setOpen]=useState(false);
  const [feed,setFeed]=useState<Feed>();
  const [error,setError]=useState(false);
  useEffect(()=>{
    if(!open) return;
    const controller=new AbortController();
    const refresh=()=>fetch("/api/civic-feed",{signal:controller.signal}).then(r=>{
      if(!r.ok)throw Error();
      return r.json();
    }).then(data=>{
      if(!controller.signal.aborted){setFeed(data);setError(false)}
    }).catch(()=>{if(!controller.signal.aborted)setError(true)});
    void refresh();
    const interval=setInterval(()=>{if(!document.hidden)void refresh()},30*60_000);
    return ()=>{controller.abort();clearInterval(interval)};
  },[open]);
  return <details className="city-list" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>시장·국회의원·시의회 활동</summary>
    {error && <p role="status">갱신하지 못했어요. 닫았다 다시 열어주세요.</p>}
    {feed ? <CivicActivities feed={feed}/> : !error && <p>공개 활동을 불러오고 있어요.</p>}
  </details>;
}
