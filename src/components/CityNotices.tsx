"use client";
import { useEffect, useState } from "react";
import { formatDateTime } from "@/lib/format";

type Board = {source:string; fetchedAt:string|null; items:{title:string;date:string;url:string;department:string}[]};
export function CityNotices(){
  const [board,setBoard]=useState<Board|null>(null);
  const [failed,setFailed]=useState(false);
  const [query,setQuery]=useState("");
  useEffect(()=>{
    const controller=new AbortController();
    fetch("/api/osan-notices",{signal:controller.signal}).then(r=>{
      if(!r.ok) throw Error();
      return r.json();
    }).then(setBoard).catch(()=>{if(!controller.signal.aborted)setFailed(true)});
    return ()=>controller.abort();
  },[]);
  const rows=board?.items.filter(i=>(i.title+" "+i.department).includes(query.trim()));
  return <details className="city-list">
    <summary>오산시청 공식 공지 {board && "· "+board.items.length+"건"}</summary>
    {board ? <>
      <p className="small muted">{board.source} · 최근 30일 이내 게시물 중 수집한 공지{board.fetchedAt && " · "+formatDateTime(board.fetchedAt)+" 수집"}</p>
      <input type="search" aria-label="공지 검색" placeholder="제목이나 부서로 찾기" value={query} onChange={e=>setQuery(e.target.value)} />
      {rows?.map(i=><a className="today-row" key={i.url} href={i.url} target="_blank" rel="noopener noreferrer">
        <small>{i.date} {i.department}</small><strong>{i.title} ↗</strong>
      </a>)}
      {!rows?.length && <p>맞는 공지가 없어요. 시청 게시판에서도 찾아보세요.</p>}
    </> : <p>{failed?"공지를 가져오지 못했어요.":"시청 공지를 불러오는 중이에요."}</p>}
    <a className="today-row" href="https://www.osan.go.kr/portal/bbs/list.do?ptIdx=111&mId=0301010000" target="_blank" rel="noreferrer">시청 게시판 전체 보기 ↗</a>
  </details>
}
