"use client";

import { SharePlace } from "./SharePlace";
import { busShare } from "@/lib/bus-share";
import { useEffect, useMemo, useState } from "react";
import { invalidateJson, pollJson } from "@/lib/live/client-cache";
import { GBIS_SEARCH } from "@/lib/live/bus-positions";
import { HOME_RADIUS_M } from "@/lib/home-range";
import { alternatives, stopDirectory, stopMarkers, stopName, stopDirection, stopKey, stopsFrom,
  type Directory, type NearbyStops, type Platform } from "@/lib/stop-directory";
import type { useArrivals } from "@/lib/live/use-arrivals";
import { BusPanel, type BusStop } from "./BusPanel";
import { PinButton } from "./PinButton";
import { VisitLink } from "./PlaceDetails";

export function useStopDirectory(origin?:{lat:number;lon:number}|null,fallback?:NearbyStops|null) {
  const [data,setData]=useState<Directory|null>(null);
  const [failed,setFailed]=useState(false);
  const [attempt,setAttempt]=useState(0);
  useEffect(()=>pollJson<Directory>("/api/bus-stops",3_600_000,result=>{
    if (result?.stops?.length) {setData(result);setFailed(false)}
    else setFailed(true);
  },45_000),[attempt]);
  const local=data ? null : fallback;
  const rows=useMemo(()=>stopDirectory(data,local),[data,local]);
  const markers=useMemo(()=>stopMarkers(rows),[rows]);
  const all=useMemo(()=>stopsFrom(rows,origin),[rows,origin]);
  return {all,markers,failed,retry:()=>{invalidateJson("/api/bus-stops");setFailed(false);setAttempt(n=>n+1)}};
}

export function StopDetails({data,stop,all,select,home,pins,initialDate,onPin,closeButton}:{
  closeButton?:React.ReactNode;
  data:ReturnType<typeof useArrivals>; stop?:Platform; all:Platform[];
  select:(stop:BusStop)=>void; home:boolean; pins:string[]; initialDate?:string; onPin?:()=>void;
}) {
  const share=useMemo(()=>stop?.boarding ? busShare(stop) : undefined,[stop]);
  const near=useMemo(()=>stop ? alternatives(all,stop,home) : [],[all,stop,home]);
  if(!stop) return <p role="status">정류장 위치를 불러오고 있어요.</p>;
  const pin=<><PinButton key={stop.station_id} pins={pins} id={stopKey(stop)} name={stopName(stop)} changed={onPin}/>{closeButton}</>;
  if(!stop.boarding) return <BusPanel data={data} stop={stop} stops={near} initialDate={initialDate}
    home={home} selectedNearby={stop.dist_m<=HOME_RADIUS_M} pinControl={pin} onSelect={select}/>;
  return <section className="bus-panel" data-station-id={stop.station_id} aria-label="정류장 위치">
    <div className="bus-panel-head"><h2>{stop.name} {stop.station_no}</h2>{pin}</div>
    {stop.boarding==="terminal"
      ? <p>{stop.terminal_routes?.join(" · ")}번 버스가 운행을 마치는 곳이에요. 탈 곳은 아래 승차 정류장에서 골라 주세요.</p>
      : <p>{stop.city && stop.city+" 관리 정류장이에요. "}{stop.passing_routes?.length && "경유 노선은 "+stop.passing_routes.join(" · ")+"번이에요. "}
        승차 가능 여부는 경기버스에서 정류장 번호 {stop.station_no}로 확인하세요.</p>}
    <div className="visit-actions">
      <a href={GBIS_SEARCH} rel="noopener noreferrer" target="_blank">경기버스에서 확인 ↗</a>
      <VisitLink name={stop.name} precision={stop.station_no ? "정류장 "+stop.station_no : undefined} lat={stop.lat} lon={stop.lon}/>
      <SharePlace kind="stop" id={stop.station_id} name={stop.name} address="" {...share}/>
    </div>
    {!!near.length && <h3>가까운 승차 정류장</h3>}
    {near.map(s=><button type="button" key={s.station_id} className="today-row" onClick={()=>select(s)}>
      <strong>{stopName(s)} ›</strong><span className="small muted">{stopDirection(s)}</span>
    </button>)}
  </section>;
}
