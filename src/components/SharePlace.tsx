"use client";

import Image from "next/image";
import { useEffect, useId, useRef, useState } from "react";
import { shareHref, type SharedPlace } from "@/lib/share";
import { useMediaDialog, useMediaViewer } from "./useMediaDialog";
import { startUsageAction } from "@/lib/usage-client";
import s from "./share-place.module.css";

type Props = Pick<SharedPlace,"kind"|"id"|"name"|"address">;

const labels={card:"안내 이미지",named:"이름 QR",qr:"기본 QR"} as const;
type Format=keyof typeof labels;
const formats=Object.keys(labels) as Format[];

function ShareDialog({place,close,onUse}:{place:Props;close:()=>void;onUse:()=>void}) {
  const dialog=useMediaDialog(close,true);
  const title=useId();
  const manual=useRef<HTMLInputElement>(null);
  const [format,setFormat]=useState<Format>("card");
  const [attempt,retry]=useState(0);
  const [notice,setNotice]=useState("");
  const [copyByHand,setManual]=useState(false);
  const [result,setResult]=useState<{file:File;src:string;canSend:boolean;format:Format}|null>();
  const url=shareHref(place);
  const {name,address,kind,id}=place;
  useEffect(()=>{
    let active=true, src="";
    import("@/lib/share-card").then(m=>m.sharePng({name,address,kind,id},format)).then(file=>{
      if (!active) return;
      src=URL.createObjectURL(file);
      let canSend=false;
      try { canSend=!!navigator.share && !!navigator.canShare?.({files:[file]}) } catch {}
      setResult({file,src,canSend,format});
    }).catch(()=>{if(active)setResult(null)});
    return ()=>{active=false;if(src) URL.revokeObjectURL(src)};
  },[name,address,kind,id,format,attempt]);
  useEffect(()=>{
    if (copyByHand) {manual.current?.focus();manual.current?.select()}
  },[copyByHand]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      onUse();
      setNotice("이 장소의 링크를 복사했어요.");
      setManual(false);
    }
    catch {setManual(true);manual.current?.select();setNotice("아래 링크를 길게 누르거나 선택해서 복사하세요.")}
  }
  async function send(files?:File[]) {
    try {
      await navigator.share(files ? {files} : {title:name+" · 오산 트윈",url});
      onUse();
    } catch(error) {
      if ((error as Error)?.name!=="AbortError")
        setNotice(files ? "이미지를 저장해서 보내거나 링크를 복사하세요." : "링크를 복사해서 보내세요.");
    }
  }

  const ready=result && result.format===format ? result : null;
  const type=labels[format];
  return <dialog ref={dialog} className={s.dialog} aria-labelledby={title}
    onCancel={e=>{e.preventDefault();close()}} onClick={e=>{if(e.target===e.currentTarget)close()}}>
    <div className={s.body}>
      <div className={s.top}><h2 id={title}>{name} 공유하기</h2>
        <button type="button" onClick={close}>닫기</button></div>
      <div className={s.tabs} role="group" aria-label="공유 형식">
        {formats.map(key=><button type="button" key={key} aria-pressed={format===key}
          onClick={()=>{if(format!==key){setResult(undefined);setFormat(key);setNotice("");setManual(false)}}}>{labels[key]}</button>)}
      </div>
      <div className={s.preview}>
        {ready ? <Image unoptimized width={360} height={360} alt={name+" "+type} src={ready.src}/> :
          result===null ? <div role="alert">이미지를 만들지 못했어요.
            <button type="button" onClick={()=>{setResult(undefined);retry(v=>v+1)}}>다시 시도</button></div>
            : <span role="status">이미지를 만들고 있어요.</span>}
      </div>
      <div className={s.actions}>
        {ready?.canSend && <button type="button" className={s.primary} onClick={()=>send([ready.file])}>{type} 공유</button>}
        {ready && <a className={ready.canSend ? "" : s.primary} download={ready.file.name} href={ready.src} onClick={()=>onUse()}>{type} 저장</a>}
      </div>
      <div className={s.actions}>
        {typeof navigator.share==="function" && <button type="button" onClick={()=>send()}>링크 공유</button>}
        <button type="button" onClick={copy}>링크 복사</button>
      </div>
      <p role="status">{notice || "집 위치와 집에서의 거리는 공유되지 않아요."}</p>
      {copyByHand && <input ref={manual} readOnly value={url} aria-label="공유할 장소 링크" onFocus={e=>e.target.select()}/>}
    </div>
  </dialog>;
}

export function SharePlace(place:Props) {
  const key=shareHref(place);
  // Each dialog keeps its own callback even if a native share resolves after reopening.
  const [action,setAction]=useState<{onUse:()=>void}>();
  const {viewer,openViewer,openButton,closeViewer}=useMediaViewer(key,"osanPageViewer");
  return <>
    <button ref={openButton} type="button" className={s.share} aria-haspopup="dialog"
      aria-label={place.name+" 공유하기"} onClick={()=>{
        if (viewer) return;
        setAction({onUse:startUsageAction("share")});
        openViewer();
      }}>
      <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none"
        stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 15V3m-5 5 5-5 5 5M6 11H4v9a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-9h-2"/>
      </svg>공유하기
    </button>
    {viewer===key && action && <ShareDialog place={place} close={closeViewer} onUse={action.onUse}/>}
  </>;
}
