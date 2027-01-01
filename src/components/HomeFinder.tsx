"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { homeDistrict, type Apartment } from "@/lib/home-candidate";
import { findHomes, homeIndex, pickedHome, type AddressPoint, type HomePin } from "@/lib/home-search";
import { useMediaDialog, useMediaViewer } from "./useMediaDialog";
import "./home-finder.css";

const permissionError="위치 접근이 꺼져 있어요. 주소나 아파트 이름으로 찾아보세요.";
const unavailable="현재 위치를 알 수 없어요. 주소를 검색하거나 지도를 움직여 주세요.";
const slow="위치를 찾는 데 시간이 걸려요. 다시 시도하거나 주소를 검색해 주세요.";

// Browsers cannot cancel getCurrentPosition. Invalidate the callback on any
// new intention, including the start of a drag, before a new centre is sent.
export function useHomeLocation(active:"edit"|"new"|false, select:(point:HomePin)=>void) {
  const request=useRef<number|undefined>(undefined);
  const [status,setStatus]=useState("");
  const cancel=useCallback(()=>{
    window.clearTimeout(request.current);
    request.current=undefined;
    setStatus("");
  },[]);
  useLayoutEffect(()=>{
    if (!active) return;
    window.addEventListener("pagehide",cancel);
    window.addEventListener("osan:home",cancel);
    return ()=>{
      window.removeEventListener("pagehide",cancel);
      window.removeEventListener("osan:home",cancel);
      cancel();
    };
  },[active,cancel]);

  function locate() {
    cancel();
    if (!active) return;
    setStatus("pending");
    const finish=(message:string,point?:HomePin)=>{
      if (request.current!==timer) return;
      window.clearTimeout(timer);
      request.current=undefined;
      setStatus(message);
      if (point) select(point);
    };
    // A permission prompt can stay open beyond the API's own time limit.
    const timer=window.setTimeout(()=>finish(slow),15_000);
    request.current=timer;
    try {
      if (!navigator.geolocation?.getCurrentPosition)
        return finish("이 브라우저에서는 위치를 사용할 수 없어요. 주소를 검색해 주세요.");
      navigator.geolocation.getCurrentPosition(({coords})=>{
        if (request.current!==timer) return;
        const {latitude:lat,longitude:lon,accuracy}=coords;
        if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat)>90 || Math.abs(lon)>180)
          return finish(unavailable);
        if (!homeDistrict(lon,lat))
          return finish("현재 위치가 오산시 밖이에요. 오산에 있는 집 주소를 검색해 주세요.");
        finish("",{lat,lon,source:"gps",
          accuracy:Number.isFinite(accuracy) && accuracy>0 ? Math.ceil(accuracy) : undefined});
      },error=>finish(error.code===1 ? permissionError : error.code===3 ? slow : unavailable),
      {enableHighAccuracy:true,timeout:12_000,maximumAge:30_000});
    } catch { finish(unavailable); }
  }
  return {locate,cancel,pending:status==="pending",error:status==="pending" ? "" : status};
}

function Lens() {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.3" strokeLinecap="round">
    <circle cx="10" cy="10" r="7"/><path d="M15 15l6 6"/>
  </svg>;
}

function Target() {
  return <svg aria-hidden="true" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
    <circle cx="12" cy="12" r="8"/><circle cx="12" cy="12" r="2.6" fill="currentColor"/>
    <path d="M12 1v3m0 16v3M1 12h3m16 0h3"/>
  </svg>;
}

export function HomeFinder({apartments,position,select}:{
  apartments:Apartment[]; position:ReturnType<typeof useHomeLocation>;
  select:(point:HomePin)=>void;
}) {
  const {viewer,openViewer,closeViewer,openButton}=useMediaViewer("home","osanHomeFinder");
  return <div className="register-bar">
    <div className="home-finder">
      <button className="home-search" type="button" ref={openButton} aria-haspopup="dialog"
        onClick={()=>{position.cancel();openViewer()}}><Lens/>주소·아파트 검색</button>
      <button className="home-locate" type="button" onClick={position.pending ? position.cancel : position.locate}>
        <Target/>{position.pending ? "요청 취소" : "현재 위치"}
      </button>
    </div>
    {viewer && <SearchDialog apartments={apartments} close={closeViewer} select={select}/>}
  </div>;
}

const pageSize=24;
function SearchDialog({apartments,close,select}:{
  apartments:Apartment[]; close:()=>void; select:(point:HomePin)=>void;
}) {
  const dialog=useMediaDialog(close);
  const field=useRef<HTMLInputElement>(null);
  const list=useRef<HTMLDivElement>(null);
  const [query,setQuery]=useState("");
  const [shown,setShown]=useState(pageSize);
  const [addresses,setAddresses]=useState<AddressPoint[]|null>();
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    let keep=true;
    // One identical public asset for every visitor, independent of the query.
    import("@/lib/home-addresses.json").then(data=>{
      if (keep) setAddresses(data.default.rows);
    }).catch(()=>{if (keep) setAddresses(null)});
    return ()=>{keep=false};
  },[retry]);
  useLayoutEffect(()=>{
    const frame=dialog.current!;
    const viewport=window.visualViewport;
    const resize=()=>{
      frame.style.setProperty("--finder-height",(viewport?.height ?? window.innerHeight)+"px");
      frame.style.setProperty("--finder-top",(viewport?.offsetTop ?? 0)+"px");
    };
    resize();
    field.current?.focus({preventScroll:true});
    viewport?.addEventListener("resize",resize);
    viewport?.addEventListener("scroll",resize);
    return ()=>{
      viewport?.removeEventListener("resize",resize);
      viewport?.removeEventListener("scroll",resize);
    };
  },[dialog]);
  const index=useMemo(()=>homeIndex(apartments,addresses ?? []),[apartments,addresses]);
  const results=useMemo(()=>findHomes(index,query),[index,query]);
  const typed=!!query.trim();

  const update=(value:string)=>{
    setQuery(value);
    setShown(pageSize);
    list.current?.scrollTo(0,0);
  };
  const focusRow=(offset:number)=>{
    const rows=list.current?.querySelectorAll<HTMLButtonElement>(".home-result");
    if (!rows?.length) return;
    const i=Array.from(rows).indexOf(document.activeElement as HTMLButtonElement)+offset;
    if (i<0) field.current?.focus({preventScroll:true});
    else rows[Math.min(i,rows.length-1)]?.focus();
  };
  return <dialog ref={dialog} className="finder-dialog" aria-labelledby="home-finder-title"
    onClick={e=>{if(e.target===e.currentTarget)close()}}
    onCancel={e=>{e.preventDefault();close()}}>
    <div className="finder-inner" onKeyDown={e=>{
      if (e.nativeEvent.isComposing || e.keyCode===229) return;
      if (e.key==="ArrowDown" || e.key==="ArrowUp" || (e.key==="Enter" && e.target===field.current)) {
        e.preventDefault();
        focusRow(e.key==="ArrowUp" ? -1 : 1);
      }
    }}>
      <div className="finder-header">
        <h2 id="home-finder-title">오산에서 집 찾기</h2>
        <button type="button" onClick={close}>닫기</button>
      </div>
      <label className="finder-field">
        <Lens/>
        <input ref={field} type="search" enterKeyHint="search" inputMode="search" maxLength={80}
          aria-label="도로명, 지번 또는 아파트 이름" autoComplete="off" spellCheck={false} autoCorrect="off"
          placeholder="도로명, 지번 또는 아파트 이름" value={query} onChange={e=>update(e.target.value)}/>
      </label>
      <div ref={list} className="finder-body">
        {addresses===null && <div role="alert">주소를 불러오지 못해 아파트만 검색할 수 있어요.
          <button type="button" onClick={()=>{setAddresses(undefined);setRetry(n=>n+1)}}>다시 시도</button></div>}
        {!typed ? <>
          <p>동·호수는 빼고 입력하세요. 검색어는 이 기기에서만 사용해요.</p>
          <div className="finder-examples" aria-label="검색 예시">
            {["운암주공", "경기대로 107", "가수동 106-1"].map(example=>
              <button key={example} type="button" onClick={()=>update(example)}>{example}</button>)}
          </div>
          <p className="finder-note">아파트와 일부 건물 주소를 찾을 수 있어요. 집이 안 나오면 가까운 주소를 선택하고 지도를 움직여 주세요.</p>
        </> : <>
          <p role="status" className="finder-count">{results.length
            ? `검색 결과 ${results.length.toLocaleString("ko-KR")}곳 · 선택하면 지도로 이동해요`
            : addresses===undefined ? "주소를 불러오고 있어요." : "일치하는 주소나 아파트가 없어요."}</p>
          {!results.length && addresses!==undefined &&
            <p>도로명만 입력하거나 근처 아파트를 찾아보세요. 지도를 움직여 집 위치를 맞출 수도 있어요.</p>}
          {results.slice(0,shown).map(result=>
            <button type="button" key={result.name+"/"+result.address} className="home-result"
              onClick={()=>{select(pickedHome(result));close()}}>
              <span><strong>{result.name}</strong>
                {result.address && <small>{result.complex && result.lot ?
                  result.address.split("(")[0].trim()+" · "+result.lot :
                  (!result.complex && /\d/.test(result.lot) ? "지번 " : "")+result.address}</small>}
              </span>
              <span className="finder-dong">{result.dong} ›</span>
            </button>)}
          {results.length>shown && <button type="button" className="finder-more"
            onClick={()=>setShown(n=>n+pageSize)}>결과 더 보기</button>}
        </>}
      </div>
    </div>
  </dialog>;
}
