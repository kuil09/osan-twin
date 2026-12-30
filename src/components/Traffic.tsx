"use client";

import {useEffect, useState} from "react";
import {formatDateTime} from "@/lib/format";

export type RoadFeed = { roads: {road:string;speed:number}[]; fetchedAt:string|null; unavailable:boolean; stale:boolean };

export function useTraffic(enabled:boolean) {
  const [feed,setFeed] = useState<RoadFeed|null>(null);
  useEffect(()=>{
    if(!enabled) return;
    const controller=new AbortController();
    let busy=false;
    const refresh=async()=>{
      if(document.hidden || busy) return;
      busy=true;
      try {
        const response=await fetch("/api/traffic",{signal:controller.signal});
        if(!response.ok) throw Error();
        const payload=await response.json() as RoadFeed;
        if(!controller.signal.aborted) setFeed(payload);
      }catch{
        if(!controller.signal.aborted) setFeed(prev=>prev ? {...prev,stale:true} : {roads:[],fetchedAt:null,stale:false,unavailable:true});
      }finally{busy=false}
    };
    void refresh();
    const timer=window.setInterval(refresh,180000);
    document.addEventListener("visibilitychange",refresh);
    return ()=>{controller.abort();window.clearInterval(timer);document.removeEventListener("visibilitychange",refresh)};
  },[enabled]);
  return feed;
}

export function speedTone(speed:number) {
  return speed<15?"slow":speed<30?"medium":"fast";
}

export function Traffic({feed}:{feed:RoadFeed|null}) {
  const [q,setQ]=useState("");
  const rows=feed?.roads.filter(r=>r.road.includes(q.trim())).sort((a,b)=>a.speed-b.speed);
  return <section className="traffic-view">
    <h2>오산 도로별 평균속도</h2>
    {!feed ? <p>도로 정보를 불러오고 있습니다.</p> : feed.unavailable ? <p>현재 속도 자료를 받지 못했습니다. <a href="https://www.its.go.kr/" target="_blank" rel="noreferrer">국가교통정보센터 열기</a></p> :
      <>
        <p>{feed.stale?"이전 자료 · ":""}{formatDateTime(feed.fetchedAt)} 기준</p>
        <p className="small muted">도로명이 같은 관측 구간의 양방향 평균입니다. 진행 방향이나 개별 구간에 따라 달라질 수 있어요.</p>
        <div className="speed-legend"><span className="slow">15 미만</span><span className="medium">15~29</span><span className="fast">30 이상</span> km/h</div>
        <input type="search" className="search-input" value={q} onChange={e=>setQ(e.target.value)} placeholder="도로명 검색" aria-label="도로명 검색"/>
        {!rows?.length && <p>해당 도로의 관측값이 없습니다.</p>}
        {rows?.map(row=><div className="road-row" key={row.road}>{row.road}<strong className={speedTone(row.speed)}>{row.speed} km/h</strong></div>)}
      </>}
  </section>;
}
