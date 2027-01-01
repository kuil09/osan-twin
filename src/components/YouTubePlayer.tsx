"use client";

import { cachedJson, invalidateJson } from "@/lib/live/client-cache";
import { useLayoutEffect, useState } from "react";
import type { PlaceVideo } from "@/lib/map/post-label";
import { useMediaDialog, useMediaViewer } from "./useMediaDialog";

function Viewer({item,onClose}:{item:PlaceVideo;onClose:()=>void}) {
  const modal=useMediaDialog(onClose);
  useLayoutEffect(()=>{
    const narrow=window.matchMedia("(max-width: 239px), (max-height: 279px)");
    const check=()=>{if(narrow.matches)onClose()};
    check();
    narrow.addEventListener("change",check);
    return ()=>narrow.removeEventListener("change",check);
  },[onClose]);
  return <dialog className="youtube-dialog" ref={modal} aria-label={item.title}
    onCancel={event=>{event.preventDefault();onClose()}}>
    <header>
      <a href={item.url} target="_blank" rel="noopener noreferrer">YouTube에서 보기 ↗</a>
      <button type="button" onClick={onClose}>닫기</button>
    </header>
    <iframe title={item.title} src={"https://www.youtube-nocookie.com/embed/"+item.video.id+"?playsinline=1"}
      referrerPolicy="strict-origin-when-cross-origin" allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen />
  </dialog>;
}

export default function YouTubePlayer({item}:{item:PlaceVideo}) {
  const {viewer,openViewer,openButton,closeViewer}=useMediaViewer(item.video.id,"osanVideoViewer");
  const [status,setStatus]=useState<"loading"|"link"|"error">();
  async function checkAndOpen() {
    const button=openButton.current;
    if(!button || status==="loading")return;
    if(status==="error")invalidateJson("/api/place-videos/players");
    setStatus("loading");
    try {
      const {ids}=await cachedJson<{ids:string[]}>("/api/place-videos/players",5*60_000);
      if(!ids.includes(item.video.id)){setStatus("link");return}
      setStatus(undefined);
      if(button.isConnected && button.closest("details")?.open && !document.hidden)openViewer();
    } catch {setStatus("error")}
  }
  if(!item.video.checkPlayer || !/^[\w-]{11}$/.test(item.video.id))return null;
  return <details className="youtube-embed">
    <summary aria-label={"이 화면에서 보기 · "+item.title}>이 화면에서 보기</summary>
    <p>재생기를 열면 YouTube에 연결돼요. Google이 IP 주소와 기기 정보를 처리하고, 브라우저에 데이터를 저장하거나 광고를 표시할 수 있어요.</p>
    <p><a href="/sources#youtube" target="_blank" rel="noopener noreferrer">영상 이용 및 개인정보 처리방침</a>과{" "}
      <a href="https://www.youtube.com/t/terms" target="_blank" rel="noopener noreferrer">YouTube 이용약관</a>이 적용돼요.</p>
    {status==="link" ? <p role="status">이 영상은 위의 YouTube 링크에서 열어 주세요.</p> : <>
      <button type="button" ref={openButton} aria-disabled={status==="loading"} onClick={checkAndOpen}
        aria-label={"동의하고 재생기 열기 · "+item.title} aria-haspopup="dialog">
        {status==="loading"?"재생 가능 여부 확인 중…":"동의하고 재생기 열기"}
      </button>
      {status==="error" && <p role="status">재생 가능 여부를 확인하지 못했어요. 위의 YouTube 링크에서 바로 볼 수 있어요.</p>}
    </>}
    {viewer && <Viewer item={item} onClose={closeViewer}/>}
  </details>;
}
