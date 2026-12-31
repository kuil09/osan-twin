"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { formatClock, formatDateTime } from "@/lib/format";
import { isTrafficFresh, trafficLevels, trafficSource, trafficStyle } from "@/lib/map/traffic-lines";
import type { RoadFeed } from "./Traffic";
import type { Camera } from "@/lib/live/cameras";
import trafficCameras from "@/lib/map/traffic-cameras.json";
import { MobilityGuide } from "./MobilityGuide";
import "./traffic-controls.css";

type ControlProps = { feed: RoadFeed | null; onOpen: (panel: "traffic" | "cameras") => void };
// GITS's public CCTV menu includes its own search, logo and player. The bare
// map subpage does not initialise the CCTV list in a third-party frame.
const official = "https://gits.gg.go.kr/web/trafficInfo/webMapInfo.do?opt=3";

function Legend() {
  return <span className="road-legend">{[trafficLevels.fast,trafficLevels.medium,trafficLevels.slow].map(level =>
    <span key={level.tone}><i style={{ backgroundColor: level.color }} />{level.label}</span>)}</span>;
}

export function RoadMapLegend({feed}:{feed:RoadFeed | null}) {
  if (!isTrafficFresh(feed)) return null;
  return <>
    <b>도로 {formatClock(feed?.fetchedAt)}</b>
    <Legend />
    <span className="road-coverage">도로명별 평균 · 색선 없으면 판정 안 함</span>
  </>;
}

export function TrafficBar({feed,onOpen}: ControlProps) {
  const fresh = isTrafficFresh(feed);
  return <nav className="traffic-controls" aria-label="지도 교통 정보">
    <button type="button" onClick={() => onOpen("traffic")}>
      {fresh ? <><b>교통</b><Legend /></> : <b>도로 상황</b>}
    </button>
    <button type="button" onClick={() => onOpen("cameras")}>교통 CCTV</button>
  </nav>;
}

type LocalCamera = (typeof trafficCameras.items)[number];
type CameraProps = {camera?: LocalCamera; onCamera?: (camera?: LocalCamera) => void};
function CameraPlayer({selected,name}:{selected:string;name:string}) {
  const video = useRef<HTMLVideoElement>(null);
  const stop = useRef<()=>void>(()=>{});
  const [attempt, retry] = useState(0);
  const [state, setState] = useState<"loading"|"ready"|"failed"|"stopped">("loading");

  useLayoutEffect(() => {
    const player = video.current!;
    const controller = new AbortController();
    const {signal} = controller;
    let timer = 0;
    const release = (reason?: "failed"|"stopped") => {
      if (signal.aborted) return;
      controller.abort();
      window.clearTimeout(timer);
      if (player.hasAttribute("src")) {
        player.pause();
        player.removeAttribute("src");
        player.load();
      }
      if (reason) setState(reason);
    };
    const fail = () => release("failed");
    const cancel = () => release("stopped");
    stop.current = cancel;
    const waiting = () => {
      if (!timer) timer = window.setTimeout(fail, 15_000);
    };
    const ready = () => {
      window.clearTimeout(timer);
      timer = 0;
      setState("ready");
    };
    if (document.hidden) { cancel(); return; }
    document.addEventListener("visibilitychange", () => { if (document.hidden) cancel(); }, {signal});
    window.addEventListener("pagehide", cancel, {signal});
    player.addEventListener("error", fail, {signal});
    player.addEventListener("ended", cancel, {signal});
    player.addEventListener("waiting", waiting, {signal});
    player.addEventListener("canplay", ready, {signal});
    player.addEventListener("playing", ready, {signal});

    setState("loading");
    waiting();
    // Defer until after Strict Mode's setup/cleanup replay. A hidden tab
    // never restarts playback without another explicit user action.
    void Promise.resolve().then(async () => {
      if (signal.aborted) return;
      const response = await fetch("/api/cameras?id=" + encodeURIComponent(selected), {signal});
      const data = response.ok ? await response.json() : null;
      if (signal.aborted) return;
      if (!data?.url) return fail();
      if (document.hidden) return cancel();
      player.src = data.url;
    }).catch(fail);
    return () => release();
  }, [selected,attempt]);

  const stopped = state==="failed" || state==="stopped";
  return <div onKeyDown={event=>{
    if (event.key!=="Escape" || stopped || document.fullscreenElement) return;
    event.preventDefault();
    event.stopPropagation();
    stop.current();
    event.currentTarget.querySelector("button")?.focus({preventScroll:true});
  }}>
    {state!=="ready" && <p role="status">{state==="failed"
      ? "영상을 열지 못했어요. 경기도 지도에서 주변 지점을 찾아보세요."
      : stopped ? "영상 재생을 중지했어요." : "영상을 불러오고 있어요."}</p>}
    <video key={attempt} ref={video} hidden={stopped} controls autoPlay muted playsInline aria-label={name}/>
    <button type="button" className="chip-btn" onClick={()=>{
      if (stopped) retry(n=>n+1);
      else stop.current();
    }}>{stopped ? "영상 다시 시도" : "영상 중지"}</button>
  </div>;
}

function CopyKeyword({keyword}:{keyword:string}) {
  const [message,setMessage] = useState("");
  return <button type="button" onClick={async () => {
    try { await navigator.clipboard.writeText(keyword); setMessage("복사 완료"); }
    catch { setMessage("이름을 길게 눌러 복사"); }
  }}>{message || "검색어 복사"}</button>;
}

// The GITS page has no public point-level link. A keyword alone cannot
// distinguish the city-wide search from the camera literally named 오산.
function cameraSearch(camera?: LocalCamera, direct?: Camera) {
  if (camera) {
    const provider = camera.provider.replace("민자고속도로-", "").replace("경기도교통정보센터-경기도", "경기도교통정보센터");
    const other = camera.name === "오산IC" ? "북오산IC" : camera.name === "북오산IC" ? "오산IC" : "";
    return {
      key: "local-" + camera.id, keyword: camera.name,
      detail: camera.dong + " · " + provider + (other ? " · " + other + "와 구분" : ""),
      action: "검색 후 같은 이름 선택",
    };
  }
  if (direct) return {
    key: "direct-" + direct.id, keyword: direct.name,
    detail: direct.provider + " · 경기도 지도에 같은 지점이 없을 수 있어요.",
    action: "검색 후 주변 지점 선택",
  };
  return {key: "all", keyword: "오산", detail: "전체 지점 검색", action: "검색 후 지점 선택"};
}

function OfficialViewer({search,onClose}:{search:ReturnType<typeof cameraSearch>;onClose:()=>void}) {
  const {keyword,detail,action} = search;
  const modal = useRef<HTMLDialogElement>(null);
  useLayoutEffect(()=>{
    const dialog = modal.current!;
    dialog.showModal();
    const escape = (event:KeyboardEvent)=>{
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    const hide = ()=>{ if (document.hidden) onClose(); };
    window.addEventListener("keydown",escape,true);
    window.addEventListener("popstate",onClose);
    window.addEventListener("pagehide",onClose);
    document.addEventListener("visibilitychange",hide);
    return ()=>{
      window.removeEventListener("keydown",escape,true);
      window.removeEventListener("popstate",onClose);
      window.removeEventListener("pagehide",onClose);
      document.removeEventListener("visibilitychange",hide);
      dialog.close();
    };
  },[onClose]);
  return <dialog className="camera-dialog" ref={modal} aria-label="경기도교통정보센터 CCTV"
    onCancel={e=>{e.preventDefault();onClose();}}>
    <header>
      <div><strong>경기도교통정보센터</strong>
        <a href={official} target="_blank" rel="noopener noreferrer">새 창 ↗</a>
        <button type="button" onClick={onClose}>닫기</button>
      </div>
      <div><span>‘<b>{keyword}</b>’ {action}<small>{detail}</small></span><CopyKeyword keyword={keyword}/></div>
    </header>
    <div className="camera-viewport">
      <iframe title="경기도교통정보센터 공식 CCTV 검색 및 재생" src={official}
        referrerPolicy="no-referrer" sandbox="allow-forms allow-scripts allow-same-origin" allow="fullscreen" />
    </div>
  </dialog>;
}

function Cameras({camera, onCamera}:CameraProps) {
  const [list, setList] = useState<Camera[]>([]);
  const [requested, select] = useState("");
  const [playing, setPlaying] = useState(false);
  // A map selection comes from the parent. Immediately unmount the old
  // player, including pending requests, on either route to a GITS point.
  const selected = camera ? "" : requested;
  const active = list.find(item => item.id === selected);

  const search = cameraSearch(camera, active);
  const {keyword, key, detail, action} = search;
  const [viewer,setViewer] = useState<string>();
  const openButton = useRef<HTMLButtonElement>(null);
  const viewing = useRef(false);
  const closeViewer = useCallback(()=>{
    if (!viewing.current) return;
    viewing.current=false;
    setViewer(undefined);
    if (history.state?.osanCameraViewer) history.back();
    openButton.current?.focus({preventScroll:true});
  },[]);
  function openViewer() {
    if (viewing.current) return;
    viewing.current=true;
    // Keep the ITS label for manual search but release the player. Closing
    // the official map must not start another stream.
    setPlaying(false);
    // Preserve the sheet's level. A back gesture closes only the viewer.
    const {osanStack,level}=history.state ?? {};
    if (!history.state?.osanCameraViewer) history.pushState({osanStack,level,osanCameraViewer:true},"");
    setViewer(key);
  }
  useLayoutEffect(()=>{
    if (viewer && viewer!==key) closeViewer();
  },[viewer,key,closeViewer]);
  const choice = useRef<HTMLDivElement>(null);
  function revealSelection() {
    const result = choice.current;
    const panel = result?.closest<HTMLElement>(".detail-sheet");
    if (!result || !panel) return;
    const sticky = panel.querySelector<HTMLElement>(".panel-actions")?.offsetHeight ?? 0;
    const dy = result.getBoundingClientRect().top - panel.getBoundingClientRect().top;
    panel.scrollTop += dy - sticky - 8;
    result.focus({preventScroll:true});
  }
  useEffect(() => {
    if (!camera) return;
    select("");
    const frame = requestAnimationFrame(revealSelection);
    return () => cancelAnimationFrame(frame);
  }, [camera]);
  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/cameras", { signal: controller.signal }).then(r => r.ok ? r.json() : null)
      .then(v => { if (!controller.signal.aborted && Array.isArray(v?.items)) setList(v.items); })
      .catch(() => {});
    return () => controller.abort();
  }, []);
  return <>
    <h2>오산 교통 CCTV</h2>
    {list.length>0 && <h3>바로 볼 수 있는 영상</h3>}
    {list.map(camera => <button type="button" className="today-row" key={camera.id}
      aria-pressed={selected === camera.id} onClick={() => { onCamera?.(undefined); select(camera.id); setPlaying(true); }}>
      <strong>{camera.name}</strong><small>{camera.provider} · 이 화면에서 재생</small>
    </button>)}
    {active && playing && <figure className="camera-player">
      <figcaption>{active.name} · 영상 제공 {active.provider}</figcaption>
      <CameraPlayer key={active.id} selected={active.id} name={active.name} />
    </figure>}
    {list.length>0 && <h3>경기도 지도에서 찾기</h3>}
    <div className="camera-choice" ref={choice} tabIndex={-1} role="group" aria-label={keyword + " CCTV 보기"}>
      <span><b>{keyword}</b><small>{detail}</small></span>
      <CopyKeyword key={key} keyword={keyword}/>
    </div>
    <button type="button" ref={openButton} className="camera-open" aria-haspopup="dialog" onClick={openViewer}>이 화면에서 CCTV 보기</button>
    <a className="traffic-external" href={official} target="_blank" rel="noopener noreferrer">경기도 CCTV 새 창에서 열기 ↗</a>
    {viewer && <OfficialViewer search={search} onClose={closeViewer}/>}
    <p>경기도 지도에서 ‘{keyword}’ {action}</p>
    <div className="camera-list" aria-label="오산시 교통 CCTV 지점">
      {trafficCameras.items.map(item => <button key={item.id} type="button"
        aria-pressed={item.id === camera?.id} onClick={() => {
          select("");
          if (item.id === camera?.id) revealSelection();
          else onCamera?.(item);
        }}>
        <b>{item.name}</b><small>{item.dong}</small>
      </button>)}
    </div>
    <p className="small muted">경기도교통정보센터 공개 영상 · {trafficCameras.checkedAt} 재생 점검</p>
  </>;
}

const corridors = ["경부고속도로","수도권제2순환고속도로","경기대로","동부대로","성호대로","오산로","남부대로","대원로"];
export function Traffic({feed, cameras, onOpen, camera, onCamera}: ControlProps & CameraProps & { cameras?: boolean }) {
  if (cameras) return <section className="traffic-view"><Cameras camera={camera} onCamera={onCamera} /></section>;
  const fresh = isTrafficFresh(feed);
  const rows = (feed?.roads ?? []).flatMap(({road,speed}) => {
    const state = trafficStyle(road,speed);
    return state ? [{road,state,speed}] : [];
  });
  const main = corridors.flatMap(road => rows.filter(item => item.road === road));
  const other = rows.filter(item => !corridors.includes(item.road));
  const render = ({road,state,speed}: typeof rows[number]) => <div key={road} className="road-status">
    <span>{road}</span><b><small>{speed} km/h</small><i style={{backgroundColor:state.color}} />{state.label}</b>
  </div>;
  return <section className="traffic-view">
    <h2>도로 상황</h2>
    {feed?.fetchedAt && <p className="small muted">{formatDateTime(feed.fetchedAt)} {fresh ? "관측" : "마지막 관측"}</p>}
    <div className="traffic-actions">
      <button type="button" onClick={() => onOpen("cameras")}>교통 CCTV</button>
      <a target="_blank" rel="noopener noreferrer" href={trafficSource}>경기도 교통지도 열기</a>
    </div>
    {!feed ? <p>도로 상황을 불러오고 있어요.</p> : !fresh ?
      <><p>현재 상황은 경기도 교통지도나 CCTV에서 확인하세요.</p>
        {!!main.length && <details><summary>{formatClock(feed.fetchedAt)} 관측 기록 보기</summary>{main.map(render)}</details>}</> :
      <><p className="small">색선은 도로명이 같은 관측 구간의 평균입니다. 방향별 속도는 다를 수 있어요. 색선이 없는 도로는 소통 상태를 판정하지 않아요.</p>
        {main.map(render)}
        {!!other.length && <details><summary>다른 도로 {other.length}곳</summary>{other.map(render)}</details>}
      </>}
    <MobilityGuide />
    <p className="small muted">국가교통정보센터 관측 · 경기도 소통 기준 적용</p>
  </section>;
}
