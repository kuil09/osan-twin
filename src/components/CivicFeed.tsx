"use client";
import { useEffect, useState } from "react";
type Entry={role:string;title:string;url:string;source:string;summary:string;date:string};
export function CivicFeed(){
  const [open,setOpen]=useState(false);
  const [role,setRole]=useState("전체");
  const [feed,setFeed]=useState<{items:Entry[];refreshed:boolean}>();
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
      <p className="small muted">편집 기준 2026.12.31{feed.refreshed?" · 의원 공식 유튜브 연동":" · 저장한 자료"}</p>
      {feed.items.filter(i=>role==="전체"||role===i.role).map(i=>
        <article key={i.url} className="today-row">
          <small>{i.role} · {i.date} 게시</small>
          <strong>{i.title}</strong>
          {i.summary && <span className="small">{i.summary}</span>}
          <a href={i.url} className="small" target="_blank" rel="noopener noreferrer">{i.source} ↗</a>
        </article>)}
    </> : <p>{error?"활동을 불러오지 못했어요. 닫았다 다시 열어주세요.":"공개 활동을 불러오고 있어요."}</p>}
  </details>
}
