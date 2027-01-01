"use client";
import { useEffect, useState } from "react";
import { recentNotice } from "@/lib/map/municipal";
import { pollJson } from "@/lib/live/client-cache";
import { bulletinId } from "@/lib/map/venue-news";

type Board = {source:string; fetchedAt:string|null; items:{title:string;date:string;url:string;department:string}[]};
export function CityNotices({today,exclude}:{today:string;exclude?:ReadonlySet<string>}){
  const [board,setBoard]=useState<Board|null>(null);
  const [failed,setFailed]=useState(false);
  useEffect(()=>pollJson<Board>("/api/osan-notices",30 * 60_000,value=>{
    if (!Array.isArray(value?.items)) {
      setFailed(true);
      return;
    }
    setBoard(value);
    setFailed(false);
  },60_000),[]);
  const current=board?.items.filter(item=>recentNotice(item,today));
  const rows=current?.filter(item=>!exclude?.has(bulletinId(item.url) ?? ""));
  return <details className="city-list">
    <summary>오산시청 공식 공지 {rows?.length ? "· "+rows.length+"건" : ""}</summary>
    {board ? <>
      <p className="small muted">{board.source}{board.fetchedAt && " · "+board.fetchedAt.slice(0,10).replaceAll("-",".")+" 기준"}</p>
      {failed && <p role="status">보관 자료를 다시 불러오지 못했어요.</p>}
      {rows?.map(i=><a className="today-row" key={i.url} href={i.url} target="_blank" rel="noopener noreferrer">
        <small>{i.date} {i.department}</small><strong>{i.title} ↗</strong>
      </a>)}
      {!rows?.length && (!failed || !!current?.length) && <p>{current?.length ? "이미 소개한 공지는 한 번만 보여드려요." : "최근 30일 내에 게시된 보관 공지가 없어요."}</p>}
    </> : <p>{failed?"공지를 가져오지 못했어요. 잠시 후 다시 시도합니다.":"시청 공지를 불러오는 중이에요."}</p>}
    <a className="today-row" href="https://www.osan.go.kr/portal/bbs/list.do?ptIdx=111&mId=0301010000" target="_blank" rel="noreferrer">시청 게시판 전체 보기 ↗</a>
  </details>
}
