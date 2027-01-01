"use client";

import { useState } from "react";
import dynamic from "next/dynamic";
import { SAFETY_BOARD } from "@/lib/live/safety-messages";

const SafetyMessages = dynamic(()=>import("./SafetyMessages"), {ssr:false});

export function SafetyResources({enabled=false}:{enabled?:boolean}) {
  const [open,setOpen] = useState(false);
  return (
    <details className="city-list safety-links" onToggle={e=>setOpen(e.currentTarget.open)}>
      <summary>재난문자·대피시설·침수 지도</summary>
      <a className="today-row" href="#services/shelter">
        <strong>오산시 민방위 대피소</strong>
        <span className="small">우리집에서 가까운 지하 대피시설과 위치 보기 ›</span>
      </a>
      {enabled && open && <SafetyMessages/>}
      <a className="today-row" target="_blank" rel="noreferrer" href={SAFETY_BOARD}>
        <strong>국민안전24 재난문자 조회 ↗</strong>
        <span className="small">대상 지역에서 경기도와 오산시를 선택하고 조회 기간을 정하세요.</span>
      </a>
      <a className="today-row" target="_blank" rel="noreferrer" href="https://www.safekorea.go.kr/safekorea-kor/flsm/flsm/facilitiesSafteyMap.do?menuSn=2">대피시설과 쉼터 지도 ↗</a>
      <p className="small">생활안전지도에서 오산시를 고른 뒤 어린이 안전지도나 도시침수지도, 침수흔적도를 선택하세요. 과거 침수 범위는 현재 도로 통제 상황과 다를 수 있어요.</p>
      <a className="today-row" target="_blank" rel="noreferrer" href="https://www.safemap.go.kr/main/smap.do?flag=2">생활안전지도 열기 ↗</a>
    </details>
  );
}
