"use client";

import { useEffect, useState } from "react";
import { observationKst } from "@/lib/live/water-reading";
import { safetyPage, FEED_WINDOW, MESSAGE_WINDOW, type SafetyPage } from "@/lib/live/safety-messages";

const clock = (stamp:string) => observationKst(stamp).slice(5).replace("-",".");

export default function SafetyMessages() {
  const [data,setData]=useState<SafetyPage|null>();
  useEffect(()=>{
    let request:AbortController | undefined;
    let refresh:number | undefined;
    let timeout:number | undefined;
    let expiry:number | undefined;

    function stop() {
      window.clearTimeout(refresh);
      window.clearTimeout(timeout);
      window.clearTimeout(expiry);
      request?.abort();
      request=undefined;
    }
    function suspend() {
      stop();
      setData(undefined);
    }
    function display(page:SafetyPage|null) {
      window.clearTimeout(expiry);
      const valid=safetyPage(page);
      setData(valid);
      if (!valid) return;
      const next=Math.min(Date.parse(valid.fetchedAt)+FEED_WINDOW,
        ...valid.messages.map(m=>Date.parse(m.createdAt)+MESSAGE_WINDOW));
      expiry=window.setTimeout(()=>display(valid),Math.max(1,next-Date.now()));
    }
    async function load() {
      if (document.hidden || request) return;
      const controller=request=new AbortController();
      timeout=window.setTimeout(()=>controller.abort(),6500);
      let page:SafetyPage|null=null;
      try {
        const response=await fetch("/api/safety",{
          signal:controller.signal,cache:"no-store",credentials:"omit",referrerPolicy:"no-referrer",
        });
        if (response.ok) page=safetyPage(await response.json());
      } catch {
        // The official board remains accessible through the parent panel.
      }
      if (request!==controller) return;
      window.clearTimeout(timeout);
      request=undefined;
      if (document.hidden) return;
      display(page);
      refresh=window.setTimeout(load,60_000);
    }
    function resume() {
      if (document.hidden) return suspend();
      if (request) return;
      window.clearTimeout(refresh);
      void load();
    }
    resume();
    document.addEventListener("visibilitychange",resume);
    window.addEventListener("pagehide",suspend);
    window.addEventListener("pageshow",resume);
    return ()=>{
      stop();
      document.removeEventListener("visibilitychange",resume);
      window.removeEventListener("pagehide",suspend);
      window.removeEventListener("pageshow",resume);
    };
  },[]);

  if (data===undefined) return <p role="status" className="small">오산시 재난문자를 불러오고 있어요.</p>;
  if (!data) return <p role="status" className="small">최신 문자를 불러오지 못했어요. 아래 국민안전24에서 확인하세요.</p>;

  const row=(entry:SafetyPage["messages"][number])=>
    <article key={entry.id} className="today-row">
      <strong>{entry.level} · {entry.category}</strong>
      <time className="small muted" dateTime={entry.createdAt}>{clock(entry.createdAt)} 생성</time>
      <div className="small">수신 지역 · {entry.region}</div>
      <div style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{entry.message}</div>
    </article>;
  return <section aria-label="오산시 재난문자">
    <strong>오산시 수신 문자 · 최근 24시간</strong>
    <p className="small muted">{data.source} · <time dateTime={data.fetchedAt}>{clock(data.fetchedAt)} 조회</time></p>
    <p className="small">수신 지역에 오산시가 명시된 문자만 모았어요. 전국·도 단위 등 전체 내역은 국민안전24에서 확인하세요.</p>
    {data.messages.length===0 && <p className="small" role="status">이번 조회 범위에 표시할 문자가 없어요.</p>}
    {data.messages.slice(0,3).map(row)}
    {data.messages.length>3 && <details><summary>앞선 문자 {data.messages.length-3}건</summary>
      {data.messages.slice(3).map(row)}
    </details>}
  </section>;
}
