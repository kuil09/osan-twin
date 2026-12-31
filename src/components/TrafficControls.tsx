"use client";

import { useEffect, useRef, useState } from "react";
import { formatClock, formatDateTime } from "@/lib/format";
import { isTrafficFresh, trafficLevels, trafficSource, trafficStyle } from "@/lib/map/traffic-lines";
import type { RoadFeed } from "./Traffic";
import type { Camera } from "@/lib/live/cameras";
import trafficCameras from "@/lib/map/traffic-cameras.json";
import { MobilityGuide } from "./MobilityGuide";
import "./traffic-controls.css";

type ControlProps = { feed: RoadFeed | null; onOpen: (panel: "traffic" | "cameras") => void };
const official = trafficCameras.url;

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
  const [src, setSrc] = useState("");
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    const load = async () => {
      const v = await fetch("/api/cameras?id=" + encodeURIComponent(selected), {signal: controller.signal})
        .then(r => r.ok ? r.json() : null).catch(() => null);
      if (controller.signal.aborted) return;
      if (v?.url) setSrc(v.url); else setFailed(true);
    };
    void load();
    return () => controller.abort();
  }, [selected]);
  if (failed) return <p role="status">{name} 영상을 열지 못했어요. 아래 경기도 교통지도에서 지점을 찾아보세요.</p>;
  if (!src) return <p role="status">{name} 영상을 불러오고 있어요.</p>;
  return <video controls autoPlay muted playsInline src={src} aria-label={name} onError={() => setFailed(true)} />;
}

function Cameras({camera, onCamera}:CameraProps) {
  const [list, setList] = useState<Camera[]>([]);
  const [requested, select] = useState("");
  // A map selection comes from the parent. Immediately unmount the old
  // player, including pending requests, on either route to a GITS point.
  const selected = camera ? "" : requested;
  const active = list.find(item => item.id === selected);

  const [copied, setCopied] = useState("");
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
    setCopied("");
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
    {list.map(camera => <button type="button" className="today-row" key={camera.id}
      aria-pressed={selected === camera.id} onClick={() => { onCamera?.(undefined); select(camera.id); }}>{camera.name}</button>)}
    {active && <CameraPlayer key={active.id} selected={active.id} name={active.name} />}
    {camera && <div className="camera-choice" ref={choice} tabIndex={-1} role="group" aria-label={camera.name + " CCTV 보기"}>
      <span><b>{camera.name}</b><small>{camera.dong}</small></span>
      <button type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(camera.name); setCopied("복사 완료"); }
        catch { setCopied("이름을 길게 눌러 복사"); }
      }}>{copied || "지점명 복사"}</button>
    </div>}
    <a className="traffic-external" href={official} target="_blank" rel="noopener noreferrer">경기도 CCTV 지도 열기</a>
    <p>경기도 지도에서 <b>‘{camera?.name ?? "오산"}’</b> 검색 후 {camera ?
      <>이름이 정확히 <b>‘{camera.name}’</b>인 지점을 선택하세요.</> : "CCTV 지점을 선택하세요."}
      {camera?.name === "오산IC" && " 북오산IC는 다른 지점입니다."}</p>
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
