"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { destinationLinks, deviceFor, naverRoute, naviDestination, type Destination } from "@/lib/directions";
import { loadKakaoNavi, naviConfigured } from "@/lib/kakao-navi";
import { destinationHref } from "@/lib/format";
import { publicOrigin } from "@/lib/share";
import s from "./directions.module.css";

const modes=[["public","대중교통"],["walk","도보"],["car","자동차"]] as const;
const out={target:"_blank",rel:"noopener noreferrer"};
const icons={
  public:"M5 16V6q0-3 7-3t7 3v10a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2M5 7h14M5 12h14M8 15h.5M15.5 15h.5M7 18v3m10-3v3",
  walk:"M13 4a1.5 1.5 0 1 0 0-.1M6 13l1.5-4 4-1 3.5 4 3 1M11.5 8l-1 6 4 2 2 5m-6-7L9 18l-4 3",
  car:"M4 11l2-6h12l2 6M4 11h16l1 2v5H3v-5zM6 14.5h2m8 0h2M5 18v2m14-2v2M3 9h1m16 0h1",
  map:"M3 5l6-2 6 2 6-2v16l-6 2-6-2-6 2zM9 3v16m6-14v16",
  go:"M20 4L4 11l7 2 2 7z",
  pin:"M19 10q0 4-7 11-7-7-7-11a7 7 0 1 1 14 0M15 10a3 3 0 1 1-6 0 3 3 0 1 1 6 0",
  copy:"M8 8h12v13H8zM4 16V3h12",
};
function Icon({kind}:{kind:keyof typeof icons}) {
  return <svg width="23" height="23" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.85" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d={icons[kind]}/>
  </svg>;
}

function Copy({point}:{point:Destination}) {
  const [notice,setNotice]=useState("");
  const manual=useRef<HTMLInputElement>(null);
  const label=point.address ? "주소" : "좌표";
  const text=point.address || `${point.lat}, ${point.lon}`;
  useEffect(()=>{manual.current?.select();},[notice]);
  async function copy(){
    try { await navigator.clipboard.writeText(text); setNotice("copied"); }
    catch { setNotice("manual"); manual.current?.select(); }
  }
  return <div className={s.copy}>
    <button type="button" onClick={copy}><Icon kind="copy"/>{label} 복사</button>
    <span role="status">{notice==="copied" ? "복사했어요" : notice && "직접 복사해 주세요"}</span>
    {notice==="manual" && <input readOnly ref={manual} aria-label={label} value={text} onFocus={e=>e.target.select()}/>}
  </div>;
}

export default function DirectionOptions({point,onUse}:{point:Destination;onUse:()=>void}) {
  const device=deviceFor(navigator.userAgent,navigator.maxTouchPoints);
  const links=destinationLinks(point);
  const [status,setStatus]=useState<"loading"|"error"|"ready"|"opened">();
  const request=useRef(0);
  const invalidate=()=>{request.current++;};
  useLayoutEffect(()=>{
    const cancel=()=>{
      if (document.hidden) {
        invalidate();
        setStatus(undefined);
      }
    };
    document.addEventListener("visibilitychange",cancel);
    return ()=>{invalidate();document.removeEventListener("visibilitychange",cancel);};
  },[]);
  async function navigate(){
    const ticket=++request.current;
    setStatus("loading");
    try {
      const client=await loadKakaoNavi();
      if (ticket!==request.current || document.hidden) return;
      if (navigator.userActivation && !navigator.userActivation.isActive) {
        setStatus("ready");
        return;
      }
      client.Navi.start(naviDestination(point));
      onUse();
      setStatus("opened");
    } catch { if (ticket===request.current) setStatus("error"); }
  }
  return <div className={s.choices} onClickCapture={event=>{
    if (event.target instanceof Element && !event.target.closest("button[data-navi]")) {
      invalidate();
      setStatus(undefined);
    }
  }}>
    {device!=="desktop" && <>
      <div className={s.navGroup}>
        <div className={s.groupHeader}>
          <h3>네이버 지도 앱</h3>
          <a {...out} href={links.naver} aria-label="네이버 지도 웹 검색">웹 검색 ↗</a>
        </div>
        <div className={s.modes}>
          {modes.map(([mode,label])=><a key={mode} rel="noreferrer" href={naverRoute(point,device,mode,publicOrigin)}
            aria-label={`네이버 지도 ${label}`}><Icon kind={mode}/>{label}</a>)}
        </div>
      </div>
      {naviConfigured && <div>
        <button className={s.row} type="button" data-navi="" disabled={status==="loading"} onClick={navigate}>
          <Icon kind="go"/>카카오내비<small>{status==="loading" ? "연결 중…" : "자동차 안내"}</small>
        </button>
        <div className={s.message} role="status">
          {status==="error" && "카카오내비에 연결하지 못했어요. 다시 시도하거나 아래 지도를 이용하세요."}
          {status==="ready" && "준비됐어요. 카카오내비를 한 번 더 눌러 주세요."}
          {status==="opened" && "앱이 열리지 않으면 아래 지도에서 길을 찾을 수 있어요."}
        </div>
      </div>}
    </>}
    <div className={s.maps}>
      <a className={s.row} {...out} href={destinationHref(point.name,point.lat,point.lon)}>
        <Icon kind="map"/>카카오맵<small>길찾기 ↗</small></a>
      {device==="desktop" && <a className={s.row} {...out} href={links.naver}>
        <Icon kind="pin"/>네이버 지도<small>{point.address ? "주소" : "장소"} 검색 ↗</small></a>}
      <a className={s.row} {...out} href={links.google}>
        <Icon kind="map"/>Google 지도<small>길찾기 ↗</small></a>
      {device==="ios" && <a className={s.row} {...out} href={links.apple}>
        <Icon kind="pin"/>Apple 지도<small>위치 보기 ↗</small></a>}
    </div>
    <Copy point={point}/>
    <p className={s.note}>출발지는 선택한 지도에서 정해요. 오산 트윈에 저장한 집 위치는 보내지 않아요.</p>
  </div>;
}
