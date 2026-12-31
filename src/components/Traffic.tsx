"use client";

import {useEffect, useState} from "react";
export { Traffic, TrafficBar } from "./TrafficControls";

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
