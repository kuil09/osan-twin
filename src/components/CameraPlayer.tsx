"use client";

import { useLayoutEffect, useRef, useState } from "react";
import type { Camera } from "@/lib/live/cameras";

type Phase = "loading" | "playing" | "manual" | "ended" | "failed";

export function CameraPlayer({ camera, retry, fallback }: { camera: Camera; retry: () => void; fallback?: () => void }) {
  const video = useRef<HTMLVideoElement>(null);
  const [phase, setPhase] = useState<Phase>("loading");

  useLayoutEffect(() => {
    const player = video.current!;
    const controller = new AbortController();
    const { signal } = controller;
    let destroy: (() => void) | undefined;
    let timer = 0;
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
      if (!timer) timer = window.setTimeout(fail, 15_000);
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
    player.addEventListener("playing", () => { clear(); setPhase("playing"); }, { signal });
    player.addEventListener("canplay", clear, { signal });
    wait();
    // Only the selected ID reaches our server. Media is fetched directly
    // from the provider. No HLS code or connection is needed on a normal map.
    void Promise.resolve().then(async () => {
      if (signal.aborted || document.hidden) return;
      const response = await fetch("/api/cameras?id=" + encodeURIComponent(camera.id), {
        signal, cache: "no-store", referrerPolicy: "no-referrer",
      });
      const data = response.ok ? await response.json() : null;
      if (signal.aborted || document.hidden) return;
      if (typeof data?.url !== "string" || !data.url.startsWith("https://")) return fail();
      const src: string = data.url;
      const hlsSource = data.format === "hls" || /\.m3u8$/i.test(new URL(src).pathname);
      if (hlsSource && !player.canPlayType("application/vnd.apple.mpegurl")) {
        const { default: Hls } = await import("hls.js/light");
        if (signal.aborted || document.hidden) return;
        if (!Hls.isSupported()) return fail();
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
  }, [camera.id, fallback]);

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
    <figcaption>{camera.name} · <a href="https://www.data.go.kr/data/15040466/openapi.do" target="_blank"
      rel="noopener noreferrer">국토교통부 {camera.provider}</a></figcaption>
  </figure>;
}
