"use client";

import {useState} from "react";
import {togglePin} from "@/lib/home-pins";
import "./home-pins.css";

export function PinIcon({filled=false}:{filled?:boolean}) {
  return <svg viewBox="0 0 24 24" width="18" height="18" fill={filled?"currentColor":"none"} stroke="currentColor" strokeWidth="1.9" strokeLinejoin="round" strokeLinecap="round" aria-hidden="true">
    <path d="M13 3l8 8-2.7.9-4 4-.3 4-10-10 4-.3 4-4L13 3Z"/><path d="m9 15-6.5 6.5"/>
  </svg>;
}
export function PinButton({id,name,pins,changed}:{id:string;name:string;pins:string[];changed?:()=>void}) {
  const [failed,setFailed]=useState(false);
  const pinned=pins.includes(id);
  return <span className="pin-control">
    <button type="button" className="pin-button" aria-pressed={pinned}
      aria-label={name+(pinned?" 고정 해제":" 우리집에 고정")} onClick={()=>{
        const ok=togglePin(id);
        setFailed(!ok);
        if(ok) changed?.();
      }}>
      <PinIcon filled={pinned}/>{pinned?"고정 해제":"고정"}
    </button>
    {failed && <small role="alert">저장할 수 없어요. 브라우저의 사이트 데이터 설정을 확인해 주세요.</small>}
  </span>;
}
