"use client";

import { useEffect, useState } from "react";
import { pollJson } from "@/lib/live/client-cache";
import {
  ALERT_URL, WATER_INTERVAL, WATER_URL, observationKst, validReading, type Reading,
} from "@/lib/live/water-reading";

type WaterFeed = { feeds: { id: string; status: string; retryAfterSeconds?: number; data?: Reading }[] };
function waterWait(payload: WaterFeed) {
  const seconds = payload.feeds?.find(item=>item.id==="hrfco_water")?.retryAfterSeconds;
  return seconds && Number.isSafeInteger(seconds) && seconds > 0 && seconds <= 86400 ? seconds : 0;
}
export type WaterView = { reading: Reading | null; offline: boolean };

// Map and today sheet use the same shared request. Re-age locally at each
// threshold, including across sleep, without asking the provider again.
export function watchWater(receive: (view: WaterView) => void) {
  let previous: Reading | null = null;
  let offline = false;
  let timer = 0;
  const refresh = () => {
    window.clearTimeout(timer);
    previous = validReading(previous);
    receive({reading:previous, offline});
    if (previous) {
      const boundary = Date.parse(previous.observedAt) + (previous.stale ? 6 : 2)*WATER_INTERVAL;
      timer = window.setTimeout(refresh, Math.max(1,boundary-Date.now()));
    }
  };
  const stop = pollJson<WaterFeed>("/api/feeds?only=water", WATER_INTERVAL, payload => {
    const feed = payload?.feeds?.find(item=>item.id==="hrfco_water");
    offline = feed?.status==="needs_key";
    const next = feed?.status==="active" ? validReading(feed.data) : null;
    if (offline) previous = null;
    else if (next && (!previous || Date.parse(next.observedAt) >= Date.parse(previous.observedAt))) previous = next;
    else if (previous) previous = {...previous, stale:true};
    refresh();
  }, 60_000, payload => {
    // A transient gateway error is not a ten-minute observation. Remounts
    // still coalesce and a disabled connection keeps the normal cadence.
    const feed=payload?.feeds?.find(item=>item.id==="hrfco_water");
    if (waterWait(payload)) return false;
    return feed?.status!=="needs_key" && (feed?.status!=="active" || !validReading(feed.data));
  }, payload => {
    const seconds = waterWait(payload);
    return seconds ? Date.now()+seconds*1000 : NaN;
  });
  document.addEventListener("visibilitychange", refresh);
  return () => {
    stop();
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", refresh);
  };
}

export function WaterLinks() {
  return <span className="small">
    <a href={WATER_URL} target="_blank" rel="noopener noreferrer">한강홍수통제소 수위 조회 ↗</a>
    {" · "}<a href={ALERT_URL} target="_blank" rel="noopener noreferrer">홍수특보 확인 ↗</a>
  </span>;
}

export function WaterReading({view}: {view?: WaterView}) {
  const data = view?.reading;
  return <div className="today-row">
    <strong>오산천 · 탑동대교{data && !data.stale && " 수위 "+data.currentLevel.toFixed(2)+" m"}</strong>
    {data ? <>
      {data.stale && <strong>오래된 관측 · 당시 {data.currentLevel.toFixed(2)} m</strong>}
      <span className="small muted">{observationKst(data.observedAt)} 관측 · 지점 수위로 통행 가능 여부를 판단할 수 없어요.</span>
    </> : <span className="small muted">{!view ? "수위 조회 중" : view.offline ? "앱에 수위 정보가 연결되지 않았어요." : "최근 수위를 확인할 수 없어요."} 한강홍수통제소에서 안성천을 선택하고 탑동대교를 검색하세요.</span>}
    <WaterLinks/>
  </div>;
}

export function WaterLevelPanel() {
  const [view,setView] = useState<WaterView>();
  useEffect(()=>watchWater(setView),[]);
  return <WaterReading view={view}/>;
}
