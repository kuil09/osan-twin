"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useMediaDialog, useMediaViewer } from "./useMediaDialog";

// Only enabled for the directory entries whose official Page plugin showed
// actual posts while signed out. Never infer this from a Facebook URL.
function PageTimeline({name,url,onClose}:{name:string;url:string;onClose:()=>void}) {
  const modal=useMediaDialog(onClose);
  const slot=useRef<HTMLDivElement>(null);
  const frame=useRef<HTMLIFrameElement>(null);
  const [src,setSrc]=useState("");
  const [status,setStatus]=useState<"loading"|"slow"|"loaded"|"failed">("loading");
  useLayoutEffect(()=>{
    // iframe error events do not bubble. Some blocked loads report only a load event.
    const node=frame.current;
    if (!node) return;
    const failed=()=>setStatus("failed");
    node.addEventListener("error",failed);
    return ()=>node.removeEventListener("error",failed);
  },[src]);
  useEffect(()=>{
    if (!src || status!=="loading") return;
    const timer=window.setTimeout(()=>setStatus("slow"),8000);
    return ()=>window.clearTimeout(timer);
  },[src,status]);
  useLayoutEffect(()=>{
    const box=slot.current!;
    let lastWidth=-1;
    function size() {
      const width=Math.min(500,Math.floor(box.clientWidth));
      // Safari's toolbar changes the viewport height while the reader
      // scrolls. Reloading the Page at that point loses their place.
      if(width===lastWidth)return;
      lastWidth=width;
      setStatus("loading");
      const height=Math.max(460,Math.floor(box.clientHeight));
      if(width<180){setSrc("");setStatus("failed");return}
      const params=new URLSearchParams({href:url,tabs:"timeline",width:String(width),height:String(height),
        locale:"ko_KR",small_header:"true",hide_cover:"true",show_facepile:"false",adapt_container_width:"true"});
      setSrc("https://www.facebook.com/plugins/page.php?"+params);
    }
    size();
    let update:number;
    const observer=new ResizeObserver(()=>{
      window.clearTimeout(update);
      update=window.setTimeout(size,200);
    });
    observer.observe(box);
    return ()=>{observer.disconnect();window.clearTimeout(update)};
  },[url]);
  return <dialog ref={modal} className="civic-facebook" aria-label={name+" 페이스북 게시물"}
    onCancel={e=>{e.preventDefault();onClose()}}>
    <header>
      <strong>{name} · 페이스북</strong>
      <button type="button" onClick={onClose}>닫기</button>
    </header>
    <div className="civic-frame" ref={slot}>
      {status==="failed" ? <p role="alert">글을 열지 못했어요. 아래 링크로 페이스북에서 확인해 주세요.</p> :
        src && <iframe ref={frame} key={src} title={name+" 페이스북 공개 글과 사진"} src={src} referrerPolicy="no-referrer"
          onLoad={()=>setStatus("loaded")}/>}
    </div>
    <footer>
      {/* A cross-origin iframe load event cannot establish whether posts are visible. */}
      <span role="status">{status==="slow" ? "연결이 늦어지고 있어요." : status==="loaded" ? "글이 안 보이면" :
        status==="loading" ? "글을 여는 중…" : ""}</span>
      <a href={url} target="_blank" rel="noopener noreferrer"
        aria-label={name+" 페이스북에서 열기 (새 창)"}>페이스북에서 열기 ↗</a>
    </footer>
  </dialog>;
}

export function CivicFacebook({name,url,timeline}:{name:string;url:string;timeline:boolean}) {
  const {viewer,openViewer,openButton,closeViewer}=useMediaViewer(url,"osanPageViewer");
  // Do not preconnect, announce a particular person in history, or pass the
  // site's location to a social network merely by changing the selector.
  if (!/^https:\/\/www\.facebook\.com\/(?:[a-z0-9._]+|profile\.php\?id=\d+)\/?$/i.test(url)) return null;
  return <div className="civic-fb-launch">
    {timeline ? <button type="button" ref={openButton} onClick={openViewer} aria-haspopup="dialog"
      aria-label={name+" 페이스북 글과 사진을 여기서 보기"} aria-describedby="civic-meta-notice">
      <strong>페이스북 글·사진</strong><span>여기서 보기 ›</span>
    </button> : <a href={url} target="_blank" rel="noopener noreferrer"
      aria-label={name+" 페이스북 글과 사진을 페이스북에서 열기 (새 창)"} aria-describedby="civic-meta-notice">
      <strong>페이스북 글·사진</strong><span>페이스북에서 열기 ↗</span>
    </a>}
    <small id="civic-meta-notice">
      <span>{timeline ? "열면 Meta에 연결돼요." : "이 계정은 글 미리보기를 지원하지 않아요."}</span>
      <a href="/sources#facebook" target="_blank" rel="noopener noreferrer">개인정보 안내 ↗</a>
    </small>
    {timeline && viewer===url && <PageTimeline url={url} name={name} onClose={closeViewer}/>}
  </div>;
}
