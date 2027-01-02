"use client";

import { lazy, Suspense, useEffect, useState } from "react";
import { readDestination, type Destination } from "@/lib/directions";
import { destinationHref } from "@/lib/format";
import { useMediaDialog, useMediaViewer } from "./useMediaDialog";
import s from "./directions.module.css";

function Fallback({point}:{point:Destination}) {
  return <a className={s.row} target="_blank" rel="noopener noreferrer"
    href={destinationHref(point.name,point.lat,point.lon)}>카카오맵 길찾기 ↗</a>;
}

const Options=lazy(()=>import("./DirectionOptions").catch(()=>({default:Fallback})));

function Picker({point,close}:{point:Destination;close:()=>void}) {
  const ref=useMediaDialog(close,true);
  return <dialog ref={ref} className={s.dialog} aria-labelledby="route-title"
    onClick={event=>{if (event.target===event.currentTarget) close();}}
    onCancel={event=>{event.preventDefault();close();}}>
    <div className={s.body}>
      <div className={s.header}>
        <h2 id="route-title">길찾기</h2>
        <button type="button" onClick={close}>닫기</button>
      </div>
      <div className={s.place}>
        <div>
          <strong>{point.name}</strong>
          {point.address && point.name!==point.address && <span>{point.address}</span>}
          {point.precision && <small>{point.precision}</small>}
        </div>
      </div>
      <Suspense fallback={<Fallback point={point}/>}>
        <Options point={point}/>
      </Suspense>
    </div>
  </dialog>;
}

// One handler also covers links rendered in the market guide and map sheets.
// Modified clicks, new tabs and pages without JS retain a working web link.
export function Directions() {
  const [point,setPoint]=useState<Destination>();
  const {viewer,openButton,openViewer,closeViewer}=useMediaViewer<HTMLAnchorElement>("directions","osanPageViewer");
  useEffect(()=>{
    function select(event:MouseEvent) {
      if (event.defaultPrevented || event.button!==0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (!(event.target instanceof Element)) return;
      const link=event.target.closest<HTMLAnchorElement>("a[data-directions]");
      if (!link) return;
      const destination=readDestination(link.getAttribute("href") ?? "",link.dataset.address,link.dataset.precision);
      if (!destination) return;
      event.preventDefault();
      openButton.current=link;
      setPoint(destination);
      openViewer();
    }
    document.addEventListener("click",select);
    return ()=>document.removeEventListener("click",select);
  },[openButton,openViewer]);
  return viewer && point ? <Picker point={point} close={closeViewer}/> : null;
}
