"use client";

import { useLayoutEffect, useState } from "react";
import { calendarDetail, type CalendarState } from "@/lib/event-calendar";
import { calendarPath, calendarRoute } from "@/lib/calendar-link";
import { currentEvents } from "@/lib/current-articles";
import { seoulDay } from "@/lib/service-day";
import type { LifeItem } from "./HomeApp";
import { LifeContent } from "./LifeContent";

type Props = {
  source:LifeItem;
  item:LifeItem;
  state:CalendarState;
  now:Date;
  ownsEntry:()=>boolean;
  refresh:()=>void;
  move:(item:LifeItem,state:CalendarState)=>void;
};

function CopyLink({resolve}:{resolve:()=>string|undefined}) {
  const [status,setStatus]=useState("");
  async function copy(){
    const link=resolve();
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setStatus("copied");
    } catch { setStatus(link); }
  }
  return <div className="calendar-copy">
    <button type="button" onClick={copy}>{status==="copied" ? "링크를 복사했어요" : "일정 링크 복사"}</button>
    {status && status!=="copied" && <input aria-label="복사할 일정 주소" readOnly value={status} autoFocus
      onFocus={event=>event.currentTarget.select()} onClick={event=>event.currentTarget.select()}/>}
  </div>;
}

// The calendar is already loaded when a shared or tapped article opens.
// Keep these checks out of the initial map bundle.
export function CalendarArticle({source,item,state,now,ownsEntry,refresh,move}:Props) {
  const {state:active,message,next}=calendarDetail(source,item,state,now);
  const hash=active && calendarPath(active,seoulDay(now).date,item.id);
  useLayoutEffect(()=>{
    if (!hash || !ownsEntry() || location.hash===hash || calendarRoute(location.hash)?.entry!==item.id) return;
    history.replaceState(history.state,"",location.pathname+location.search+hash);
  },[hash,item.id,ownsEntry]);

  function resolve(){
    if (!ownsEntry() || !hash || location.hash!==hash || calendarRoute(hash)?.entry!==item.id) return;
    // A suspended tab can resume after the deadline but before its timer.
    const at=new Date();
    const current=currentEvents([source],at)[0];
    const latest=current && calendarDetail(current,item,state,at).state;
    if (!latest || calendarPath(latest,seoulDay(at).date,item.id)!==hash) {
      refresh();
      return;
    }
    return location.origin+"/"+hash;
  }

  const visit=active?.view==="periods" && active.periodDay ? active.date : undefined;
  return <>
    {message && <p className="cal-hint" role="status">{message}</p>}
    {next && <div className="calendar-copy">
      <button type="button" onClick={()=>move(next.item,next.state)}>{next.label}</button>
    </div>}
    {active && <>
      <LifeContent item={item} visit={visit}/>
      <CopyLink key={hash} resolve={resolve}/>
    </>}
  </>;
}
