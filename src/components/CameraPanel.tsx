"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CameraPlayer } from "./CameraPlayer";
import type { Camera } from "@/lib/live/cameras";
import { matchCamera, nearbyCamera, type LocalCamera } from "@/lib/map/camera-points";
import sites from "@/lib/map/traffic-cameras.json";

export type CameraProps = {camera?: LocalCamera; onCamera?: (camera?: LocalCamera) => void};

function OfficialCameras({ point }: { point?: LocalCamera }) {
  const keyword = point?.name ?? "오산";
  const [copied, setCopied] = useState(false);
  const [manual, setManual] = useState(false);
  return <div className="camera-fallback">
    <div className="camera-guide">
      <span>경기도 지도에서 <strong>‘{keyword}’</strong> 검색 후 {point ? "같은 이름을" : "지점을"} 선택하세요.</span>
      <button type="button" onClick={async () => {
        try { await navigator.clipboard.writeText(keyword); setCopied(true); }
        catch { setManual(true); }
      }}>{copied ? "복사 완료" : manual ? "이름 길게 누르기" : "이름 복사"}</button>
    </div>
    <div className="camera-viewport">
      <iframe title="경기도교통정보센터 공식 CCTV 검색 및 재생" src={sites.url}
        referrerPolicy="no-referrer" sandbox="allow-forms allow-scripts allow-same-origin" allow="autoplay; fullscreen" />
    </div>
  </div>;
}

function localDetail(camera:LocalCamera) {
  const source = camera.provider.replace("민자고속도로-", "").replace("경기도교통정보센터-경기도", "경기도교통정보센터");
  return camera.dong + " · " + source;
}

// One media surface per open sheet. Replacing a selection tears down the old
// player before loading its successor. A hidden tab cannot keep a live feed.
export function CameraPanel({camera, onCamera}:CameraProps) {
  const [list, setList] = useState<Camera[] | null>(null);
  const [requested, select] = useState("");
  const [attempt, retry] = useState(0);
  const [paused, pause] = useState(false);
  const choice = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const stop = () => pause(true);
    const visibility = () => { if (document.hidden) stop(); };
    visibility();
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", stop);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("pagehide", stop);
    };
  }, []);
  useEffect(() => {
    if (paused) return;
    const controller = new AbortController();
    const {signal} = controller;
    void Promise.resolve().then(async () => {
      if (signal.aborted || document.hidden) return;
      const response = await fetch("/api/cameras", {signal, referrerPolicy:"no-referrer"});
      const result = response.ok ? await response.json() : null;
      if (!signal.aborted) setList(Array.isArray(result?.items) ? result.items : []);
    }).catch(() => { if (!signal.aborted) setList([]); });
    return () => controller.abort();
  }, [paused]);

  function reveal() {
    const result = choice.current;
    const panel = result?.closest<HTMLElement>(".detail-sheet");
    if (!result || !panel) return;
    panel.scrollTop = 0;
    result.focus({ preventScroll:true });
  }
  useLayoutEffect(() => {
    if (!camera) return;
    select("");
    if (!document.hidden) pause(false);
    const id = requestAnimationFrame(reveal);
    return () => cancelAnimationFrame(id);
  }, [camera]);

  const streams = list ?? [];
  const points = sites.items.map(item => ({item, video:matchCamera(item, streams)}));
  const others = streams.filter(stream => !points.some(p => p.video?.id === stream.id));
  const first = points.find(p => p.video);
  const explicit = !camera && others.find(item => item.id === requested);
  const point = camera ?? (explicit ? undefined : first?.item);
  const exact = point ? points.find(p => p.item.id === point.id)?.video : explicit || others[0];
  const nearby = point && !exact ? nearbyCamera(point, streams) : undefined;
  const active = exact ?? nearby?.camera;
  const name = point?.name ?? active?.name ?? "오산";
  const key = (point?.slug ?? "") + "/" + (active?.id ?? "official") + "/" + attempt;
  const again = () => { retry(n => n+1); pause(false); };
  function choose(local?:LocalCamera, video?:Camera) {
    select(video?.id ?? "");
    onCamera?.(local);
    pause(false);
    requestAnimationFrame(reveal);
  }

  return <section className="traffic-view camera-panel" aria-label="오산 교통 CCTV">
    <div className="camera-choice" ref={choice} tabIndex={-1} role="group" aria-label={name+" CCTV"}>
      <h2><b>{name}</b> <span>{nearby ? "주변 CCTV" : "CCTV"}</span></h2>
      {point && !nearby && <small>{localDetail(point)}</small>}
    </div>
    {paused ? <div className="camera-resume">
      <span role="status">화면을 벗어나 재생을 중지했어요.</span>
      <button type="button" onClick={again}>다시 연결</button>
    </div> : !list ? <div className="camera-screen"><div className="camera-message" role="status">
      교통 영상을 불러오고 있어요.
    </div></div> : active ? <>
      {nearby && <p className="camera-near" role="status">{name} 영상이 없어 <strong>직선 {nearby.meters}m 거리의 {active.name}</strong> 영상을 표시합니다.</p>}
      <CameraPlayer key={key} camera={active} retry={again}/>
    </> : <OfficialCameras key={key} point={point}/>}
    <h3>오산시 CCTV 지점</h3>
    <div className="camera-list" aria-label="오산시 교통 CCTV 지점">
      {points.map(({item, video}) => <button key={item.id} type="button"
        aria-pressed={item.id === point?.id} onClick={() => choose(item)}>
        <b>{item.name}</b><small>{item.dong}{video ? " · 바로 재생" : ""}</small>
      </button>)}
      {others.map(item => <button key={item.id} type="button"
        aria-pressed={!point && item.id === active?.id} onClick={() => choose(undefined,item)}>
        <b>{item.name}</b><small>바로 재생</small>
      </button>)}
    </div>
    <a className="traffic-external" href={sites.url} target="_blank" rel="noopener noreferrer">경기도 교통지도 새 창에서 열기 ↗</a>
    <p className="small muted">경기도교통정보센터 · {sites.checkedAt} 지점 기준</p>
  </section>;
}
