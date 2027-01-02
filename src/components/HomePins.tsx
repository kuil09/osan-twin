"use client";

import dynamic from "next/dynamic";
import { useMemo, type ReactNode } from "react";
import { stopDirection, stopName, stopKey, type Platform } from "@/lib/stop-directory";
import { placeKey, schoolMarker } from "@/lib/home-pins";
import { HOME_RADIUS_M } from "@/lib/home-range";
import { distanceText } from "@/lib/place-format";
import { sites, type Site } from "@/lib/map/sites";
import type { HomeMarker } from "./CityMap";
import type { NearbyPlace } from "./HomeApp";
import { PinButton } from "./PinButton";

const SchoolMeals=dynamic(()=>import("./SchoolMeals").then(m=>m.SchoolMeals));
const station=sites.find(s=>s.id==="osan-station")!;
export type PinView="saved"|"stops"|"care";

type Props={
  pins:string[]; view:PinView; setView:(view:PinView)=>void;
  home:boolean; all:Platform[]; places:NearbyPlace[]; civics:HomeMarker[];
  stopError:boolean; retryStops:()=>void; chooseStop:(stop:Platform)=>void;
  chooseSite:(site:Site)=>void; choosePlace:(place:NearbyPlace)=>void;
  chooseCivic:(m:HomeMarker)=>void; resetStop:()=>void;
};

function PinRow({id,name,open,children,pins,changed}:{
  id:string; name:string; open?:()=>void; children?:ReactNode; pins:string[]; changed?:()=>void;
}) {
  return <div className="pin-row" data-place={id}>
    <button type="button" data-entry={id} onClick={open} disabled={!open} className="pin-open">
      <strong>{name}{open && " ›"}</strong>{children}
    </button>
    <PinButton id={id} name={name} pins={pins} changed={changed}/>
  </div>;
}

export function HomePins({pins,home,view,setView,all,places,civics,stopError,retryStops,chooseStop,chooseSite,choosePlace,chooseCivic,resetStop}:Props) {
  const stops=useMemo(()=>all.filter(s=>!s.boarding),[all]);
  const other=all.filter(s=>s.boarding);
  const care=places.filter(p=>p.kind==="clinic" || p.kind==="pharmacy");
  const nearby=stops.filter(s=>s.dist_m<=HOME_RADIUS_M);
  const distance=(dist?:number|null)=>dist!=null && Number.isFinite(dist) ? distanceText(dist) : "";
  const stopRow=(s:Platform)=>{
    const lines=[...new Set(s.routes.map(r=>r.route_no))];
    return <PinRow key={stopKey(s)} id={stopKey(s)} name={stopName(s)} pins={pins} open={()=>chooseStop(s)} changed={resetStop}>
      {!!stopDirection(s) && <span>{stopDirection(s)}</span>}
      <small>{[distance(s.dist_m),lines.length ? "버스 "+lines.slice(0,5).join(" · ")+(lines.length>5?" 외 "+(lines.length-5)+"개":""):""].filter(Boolean).join(" · ")}</small>
    </PinRow>;
  };
  const siteRow=(s:Site)=><PinRow key={s.id} id={"site:"+s.id} name={s.name} pins={pins} open={()=>chooseSite(s)}>
    <span>{s.id==="osan-station"?"1호선·일반열차·시외·공항버스":s.category}</span>
  </PinRow>;
  const placeRow=(p:NearbyPlace)=><PinRow key={placeKey(p)} id={placeKey(p)} name={p.name} pins={pins} open={()=>choosePlace(p)}>
    {p.activity?.text && <span>{p.activity.text}</span>}
    <small>{[distance(p.dist_m),p.addr].filter(Boolean).join(" · ")}</small>
  </PinRow>;
  const savedRow=(key:string)=>{
    const stop=all.find(s=>stopKey(s)===key);
    if(stop) return stopRow(stop);
    const site=sites.find(s=>"site:"+s.id===key);
    if(site) return siteRow(site);
    const place=places.find(p=>placeKey(p)===key);
    if(place) return placeRow(place);
    // Keep old shared-campus pins usable alongside new individual pins.
    const school=key.startsWith("civic:school:") ? key.slice("civic:school:".length) : "";
    const civic=civics.find(m=>m.id===key) ?? (school && schoolMarker(civics,school));
    if(civic && school) return <div key={key} className="pin-school">
      <PinRow id={key} name={school} pins={pins} open={()=>chooseCivic(civic)}>
        <small>{civic.lines?.[1]}</small>
      </PinRow>
      <SchoolMeals name={school}/>
    </div>;
    if(civic) return <PinRow key={key} id={key} name={civic.label} pins={pins} open={()=>chooseCivic(civic)}>
      <small>{civic.lines?.[1]}</small>
    </PinRow>;
    const kind=key.startsWith("stop:")?"정류장":"장소";
    return <PinRow key={key} id={key} name={"고정한 "+kind} pins={pins}>
      <small>{(kind==="정류장" ? !all.length && !stopError : !places.length) ? "정보를 불러오고 있어요." : "지금은 이 장소의 정보를 열 수 없어요."}</small>
    </PinRow>;
  };
  return <div className="pin-list">
    <div role="group" className="pin-tabs" aria-label="우리집 장소 종류">
      {([["saved","고정 "+pins.length],["stops","버스 정류장"],["care","병의원·약국"]] as const).map(([id,label])=>
        <button type="button" key={id} aria-pressed={view===id} onClick={()=>setView(id)}>{label}</button>)}
    </div>
    {stopError && view!=="care" && <div className="nearby-outage" role="status">
      정류장 전체 목록을 불러오지 못했어요.<button className="nearby-retry" onClick={retryStops}>다시 시도</button>
    </div>}
    {view==="saved" ? <>
      {!pins.length && <p>자주 타는 방향의 정류장과 자주 찾는 장소를 고정해 두세요. 이 브라우저에만 저장돼요.</p>}
      {pins.map(savedRow)}
      {!pins.includes("site:"+station.id) && siteRow(station)}
      {!pins.length && <>
        {stops.slice(0,2).map(stopRow)}
        {care.slice(0,1).map(placeRow)}
        <button type="button" className="today-row pin-more" onClick={()=>setView("stops")}>버스 정류장 전체 보기 ›</button>
      </>}
      <a className="pin-settings" href="/sources#privacy">집 위치·이용 통계 설정 <span aria-hidden="true">›</span></a>
    </> : view==="stops" ? <>
      <p className="small muted">{home?"집":"지도 중심"}에서 직선거리순 · 승차 정류장 {stops.length}곳</p>
      {!all.length && !stopError && <p role="status">정류장을 불러오고 있어요.</p>}
      {nearby.length>0 && <>
        <h3>900m 안 {nearby.length}곳</h3>
        {nearby.map(stopRow)}
      </>}
      {stops.length>nearby.length && <>
        <h3>900m 밖 {stops.length-nearby.length}곳</h3>
        {stops.slice(nearby.length).map(stopRow)}
      </>}
      {!!other.length && <><h3>종점과 그 밖의 정류장 {other.length}곳</h3>{other.map(stopRow)}</>}
    </> : <>
      <p className="small muted">{home?"집":"지도 중심"}에서 직선거리순</p>
      {!care.length && <p role="status">지금은 병의원·약국 목록을 표시할 수 없어요.</p>}
      {care.map(placeRow)}
    </>}
  </div>;
}
