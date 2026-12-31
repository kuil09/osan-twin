"use client";
import { useEffect, useState } from "react";
type Entry={role:string;title:string;url:string;source:string;summary:string;date:string};
export function CivicFeed(){
  const [open,setOpen]=useState(false);
  const [role,setRole]=useState("전체");
  const [feed,setFeed]=useState<{items:Entry[];refreshed:boolean;councilRefreshed:boolean}>();
  const [query,setQuery]=useState("");
  const filtered=feed?.items.filter(i=>(role==="전체"||role===i.role)&&
    [i.title,i.summary,i.source].join(" ").replace(/\s/g,"").includes(query.replace(/\s/g,"")));
  const [error,setError]=useState(false);
  useEffect(()=>{
    if(!open || feed) return;
    const controller=new AbortController();
    fetch("/api/civic-feed",{signal:controller.signal}).then(r=>{
      if(!r.ok)throw Error();
      return r.json();
    }).then(setFeed).catch(()=>{if(!controller.signal.aborted)setError(true)});
    return ()=>controller.abort();
  },[open,feed]);
  return <details className="city-list" onToggle={e=>setOpen(e.currentTarget.open)}>
    <summary>시장·국회의원·시의회 활동</summary>
    <p className="small muted">공개 영상과 회의록, 보도에서 추린 활동입니다. 게시일 순으로 정리했으며 제안과 예산 요청은 이후 달라질 수 있어요.</p>
    {["전체","오산시장","국회의원","시의회"].map(r=>
      <button type="button" key={r} className={role===r?"chip-btn on":"chip-btn"} aria-pressed={role===r} onClick={()=>setRole(r)}>{r}</button>)}
    {feed ? <>
      <p className="small muted">시장 보도 2026.12.31 편집 · 의원 영상 {feed.refreshed?"연동":"저장본"} · 시의회 보도 {feed.councilRefreshed?"연동":"저장본"}</p>
      <input type="search" aria-label="활동 주제나 동 이름 검색" placeholder="주제나 동 이름으로 찾기" value={query} onChange={e=>setQuery(e.target.value)}/>
      {["예산","교통","교육"].map(topic=>
        <button className="chip-btn" type="button" key={topic} onClick={()=>{setRole("전체");setQuery(topic)}}>{topic} 비교</button>)}
      {query && <button className="chip-btn" type="button" onClick={()=>setQuery("")}>검색 지우기</button>}
      {!filtered?.length && <p>게시물에 해당 표현이 없어요. 다른 주제나 지역으로 검색해 보세요.</p>}
      {filtered?.map(i=>
        <article key={i.url} className="today-row">
          <small>{i.role} · {i.date} 게시</small>
          <strong>{i.title}</strong>
          {i.summary && <span className="small">{i.summary}</span>}
          <a href={i.url} className="small" target="_blank" rel="noopener noreferrer">{i.source} ↗</a>
        </article>)}
    </> : <p>{error?"활동을 불러오지 못했어요. 닫았다 다시 열어주세요.":"공개 활동을 불러오고 있어요."}</p>}
  </details>
}
