"use client";
import { useEffect, useState } from "react";
import { formatDateTime } from "@/lib/format";
import { cachedJson } from "@/lib/live/client-cache";
import { bulletinId } from "@/lib/map/venue-news";

type Board = {source:string; fetchedAt:string|null; items:{title:string;date:string;url:string;department:string}[]};
export function CityNotices({exclude}:{exclude?:ReadonlySet<string>}){
  const [board,setBoard]=useState<Board|null>(null);
  const [failed,setFailed]=useState(false);
  useEffect(()=>{
    let active=true;
    cachedJson<Board>("/api/osan-notices",60_000).then(value=>{
      if(active)setBoard(value);
    }).catch(()=>{if(active)setFailed(true)});
    return ()=>{active=false};
  },[]);
  const rows=board?.items.filter(item=>!exclude?.has(bulletinId(item.url) ?? ""));
  return <details className="city-list">
    <summary>오산시청 공식 공지 {rows?.length ? "· "+rows.length+"건" : ""}</summary>
    {board ? <>
      <p className="small muted">{board.source} · 최근 30일 이내 게시물 중 수집한 공지{board.fetchedAt && " · "+formatDateTime(board.fetchedAt)+" 수집"}</p>
      {rows?.map(i=><a className="today-row" key={i.url} href={i.url} target="_blank" rel="noopener noreferrer">
        <small>{i.date} {i.department}</small><strong>{i.title} ↗</strong>
      </a>)}
      {!rows?.length && <p>{board.items.length ? "이미 소개한 공지는 한 번만 보여드려요." : "지금은 새 공지가 없어요."}</p>}
    </> : <p>{failed?"공지를 가져오지 못했어요.":"시청 공지를 불러오는 중이에요."}</p>}
    <a className="today-row" href="https://www.osan.go.kr/portal/bbs/list.do?ptIdx=111&mId=0301010000" target="_blank" rel="noreferrer">시청 게시판 전체 보기 ↗</a>
  </details>
}
