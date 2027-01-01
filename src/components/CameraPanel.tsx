"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { CameraPlayer, type PlayerCamera } from "./CameraPlayer";
import type { Camera } from "@/lib/live/cameras";
import { cameraViewer, matchCamera, type LocalCamera } from "@/lib/map/camera-points";
import sites from "@/lib/map/traffic-cameras.json";

export type CameraProps = {camera?: LocalCamera; onCamera?: (camera?: LocalCamera) => void};

const roads = ["시내 교차로", "국도 1호선", "경부고속도로", "수도권제2순환선", "평택화성고속도로"];

function localDetail(point: LocalCamera) {
  const source = point.provider.replace("민자고속도로-", "").replace("경기도교통정보센터-경기도", "경기도교통정보센터");
  return [point.road === "시내 교차로" ? "" : point.road, point.dong,
    source === "국가교통정보센터" ? "" : source].filter(Boolean).join(" · ");
}

// The keyed player makes one decision per selection. A slow directory
// response must never stall, interrupt or replace an already playing frame.
function PointPlayer({point, direct, retry}: {point: LocalCamera; direct?: Camera; retry: () => void}) {
  const [native, setNative] = useState<PlayerCamera | undefined>(() =>
    direct ?? (point.itsName ? {point:point.slug, name:point.itsName, provider:"국가교통정보센터"} : undefined));
  const [loaded, setLoaded] = useState(false);
  const fallback = useCallback(() => setNative(undefined), []);
  if (native) return <CameraPlayer camera={native} retry={retry} fallback={fallback}/>;
  const href = cameraViewer(point);
  return <figure className="camera-player">
    <div className="camera-viewport" data-aspect={point.aspect ?? "16:9"} aria-busy={!loaded}>
      {!loaded && <span className="camera-connecting" role="status">{point.name} 영상 연결 중…</span>}
      <iframe title={point.name + " 교통 영상 · 모두의 CCTV"} src={href}
        onLoad={() => setLoaded(true)} scrolling="no"
        {...{credentialless:""}} loading="eager" referrerPolicy="no-referrer"
        sandbox="allow-scripts allow-same-origin"
        allow="autoplay; fullscreen; picture-in-picture; geolocation 'none'; microphone 'none'; camera 'none'"/>
    </div>
    <figcaption className="camera-credit">
      <a href={href} target="_blank" rel="noopener noreferrer">모두의 CCTV · {point.viewerName}</a>
      <button type="button" onClick={retry} aria-label={point.name + " 영상 새로고침"}>새로고침</button>
    </figcaption>
  </figure>;
}

export function CameraPanel({camera, onCamera}:CameraProps) {
  const [list, setList] = useState<Camera[]>([]);
  const [requested, select] = useState("");
  const [attempt, retry] = useState(0);
  const [paused, pause] = useState(() => typeof document !== "undefined" && document.hidden);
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

  // New feeds may appear before the next review of the mapped catalogue.
  // Discovery never blocks playback or replaces the current player.
  useEffect(() => {
    if (paused) return;
    const controller = new AbortController();
    const {signal} = controller;
    void Promise.resolve().then(async () => {
      if (signal.aborted || document.hidden) return;
      const response = await fetch("/api/cameras", {signal, referrerPolicy:"no-referrer"});
      const result = response.ok ? await response.json() : null;
      if (!signal.aborted && Array.isArray(result?.items)) setList(result.items);
    }).catch(() => { /* The curated players are independent of this service. */ });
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

  const points = sites.items.map(item => ({item, video:matchCamera(item, list)}));
  const others = list.filter(stream => !points.some(p => p.video?.id === stream.id));
  const extra = !camera ? others.find(item => item.id === requested) : undefined;
  const direct = camera && points.find(p => p.item.id === camera.id)?.video;
  const name = camera?.name ?? extra?.name;
  const again = () => { retry(n => n+1); pause(false); };
  function choose(local?:LocalCamera, video?:Camera) {
    select(video?.id ?? "");
    onCamera?.(local);
    if (!local) { pause(false); requestAnimationFrame(reveal); }
  }

  return <section className="traffic-view camera-panel" aria-label="오산 교통 CCTV">
    <div className="camera-choice" ref={choice} tabIndex={-1} role="group" aria-label={(name ?? "오산")+" CCTV"}>
      <h2><b>{name ?? "오산"}</b> <span>CCTV</span></h2>
      {camera && <small>{localDetail(camera)}</small>}
    </div>
    {paused ? <div className="camera-resume">
      <span role="status">화면을 벗어나 재생을 중지했어요.</span>
      <button type="button" onClick={again}>다시 연결</button>
    </div> : camera ?
      <PointPlayer key={camera.slug+"/"+attempt} point={camera} direct={direct} retry={again}/> :
      extra ? <CameraPlayer key={extra.id+"/"+attempt} camera={extra} retry={again}/> :
      <p role="status">이 주소의 CCTV가 목록에 없어요. 아래에서 지점을 선택해 주세요.</p>}
    <div className="camera-list" role="group" aria-label="오산시 교통 CCTV 지점">
      {roads.map(road => <div className="camera-road" key={road} role="group" aria-label={road}>
        <h3>{road}</h3>
        {points.filter(({item}) => item.road === road).map(({item}) => <button key={item.id} type="button"
          aria-pressed={item.id === camera?.id} onClick={() => choose(item)}>
          <b>{item.name}</b><small>{item.dong}</small>
        </button>)}
      </div>)}
      {others.length > 0 && <div className="camera-road" role="group" aria-label="기타 지점">
        <h3>기타 지점</h3>
        {others.map(item => <button key={item.id} type="button"
          aria-pressed={item.id === extra?.id} onClick={() => choose(undefined,item)}>
          <b>{item.name}</b><small>{item.provider}</small>
        </button>)}
      </div>}
    </div>
  </section>;
}
