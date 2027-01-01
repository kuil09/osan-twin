"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { Camera } from "@/lib/live/cameras";

export type PlayerCamera = Pick<Camera, "provider" | "name"> &
  ({id: string; point?: never} | {point: string; id?: never});

type Phase = "loading" | "playing" | "manual" | "ended" | "failed";

export function CameraPlayer({ camera, retry, fallback }: { camera: PlayerCamera; retry: () => void; fallback?: () => void }) {
  const query = camera.point !== undefined ? "point=" + encodeURIComponent(camera.point)
    : "id=" + encodeURIComponent(camera.id);
  const video = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<Phase>("loading");

  useLayoutEffect(() => {
    const player = video.current!;
    const controller = new AbortController();
    const { signal } = controller;
    let destroy: (() => void) | undefined;
    let timer = 0;
    let hasPlayed = false;
    const clear = () => {
      window.clearTimeout(timer);
      timer = 0;
    };
    function release(reason?: "failed" | "ended") {
      if (signal.aborted) return;
      controller.abort();
      clear();
      destroy?.();
      player.pause();
      if (player.hasAttribute("src")) {
        player.removeAttribute("src");
        player.load();
      }
      if (reason === "failed" && fallback) fallback();
      else if (reason) setPhase(reason);
    }
    const fail = () => release("failed");
    const wait = () => {
      // The provider can take several seconds to produce its first segment.
      // A mapped point also has its own independently verified public player.
      if (!timer) timer = window.setTimeout(fail, fallback && !hasPlayed ? 6_500 : 15_000);
    };
    const play = () => {
      if (signal.aborted || document.hidden) return;
      player.muted = true;
      void player.play().catch(error => {
        if (signal.aborted) return;
        if (error.name === "NotAllowedError") {
          clear();
          setPhase("manual");
        } else fail();
      });
    };
    player.addEventListener("error", fail, { signal });
    player.addEventListener("ended", () => release("ended"), { signal });
    player.addEventListener("waiting", wait, { signal });
    player.addEventListener("playing", () => { hasPlayed=true; clear(); setPhase("playing"); }, { signal });
    player.addEventListener("canplay", clear, { signal });
    wait();
    // Only the selected public point reaches our server. Media is fetched directly
    // from the provider. No HLS code or connection is needed on a normal map.
    void Promise.resolve().then(async () => {
      if (signal.aborted || document.hidden) return;
      const response = await fetch("/api/cameras?" + query, {
        signal, cache: "no-store", referrerPolicy: "no-referrer",
      });
      const data = response.ok ? await response.json() : null;
      if (signal.aborted || document.hidden) return;
      if (typeof data?.url !== "string" || !data.url.startsWith("https://")) return fail();
      const src: string = data.url;
      const hlsSource = data.format === "hls" || /\.m3u8$/i.test(new URL(src).pathname);
      // Chromium can advertise "maybe" for native HLS but reject a cold
      // ITS playlist with just one segment. Prefer MSE on capable browsers.
      // Devices with native HLS only (including older iPhones) use video.src.
      const native = player.canPlayType("application/vnd.apple.mpegurl");
      if (hlsSource && (typeof MediaSource !== "undefined" || !native)) {
        const { default: Hls } = await import("hls.js/light");
        if (signal.aborted || document.hidden) return;
        if (!Hls.isSupported()) {
          if (!native) return fail();
          player.src = src;
          return play();
        }
        const hls = new Hls({ maxBufferLength: 10, maxMaxBufferLength: 20, backBufferLength: 0 });
        destroy = () => hls.destroy();
        hls.on(Hls.Events.ERROR, (_, event) => { if (event.fatal) fail(); });
        hls.once(Hls.Events.MANIFEST_PARSED, play);
        hls.attachMedia(player);
        hls.loadSource(src);
      } else {
        player.src = src;
        play();
      }
    }).catch(fail);
    return () => release();
  }, [query, fallback]);

  return <figure className="camera-player">
    <div className="camera-screen">
      <video ref={video} controls autoPlay muted playsInline aria-label={camera.name + " 교통 영상"} />
      {phase !== "playing" && phase !== "manual" && <div className="camera-message" role="status">
        {phase === "loading" ? "영상을 불러오고 있어요." : <>
          {phase === "ended" ? "제공된 영상이 끝났어요." : "이 지점의 영상을 열지 못했어요."}
          <button type="button" onClick={retry}>{phase === "ended" ? "다시 재생" : "영상 다시 시도"}</button>
        </>}
      </div>}
    </div>
    {phase === "manual" && <p role="status">자동 재생이 꺼져 있어요. 영상의 재생 버튼을 눌러 주세요.</p>}
    <figcaption className="camera-credit">
      <span>{!fallback && camera.name + " · "}<a href="https://www.data.go.kr/data/15040466/openapi.do" target="_blank"
        rel="noopener noreferrer">국토교통부 {camera.provider}</a></span>
      {phase !== "failed" && phase !== "ended" && <button type="button" onClick={retry}
        aria-label={camera.name + " 영상 새로고침"}>새로고침</button>}
    </figcaption>
  </figure>;
}
