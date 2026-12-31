"use client";

import { useEffect, useState } from "react";
import { formatDateTime, haversineM } from "@/lib/format";
import { pollJson } from "@/lib/live/client-cache";
import { watchObservation } from "@/lib/live/watch-observation";
export { Traffic, TrafficBar } from "./TrafficControls";

export type RoadFeed = { roads: {road:string;speed:number}[]; fetchedAt:string|null; unavailable:boolean; stale:boolean };
type EventFeed = {
  fetched_at: string | null; stale?: boolean;
  items: Array<{ road: string; message: string; lat: number; lon: number }>;
};

export function useTraffic(enabled: boolean) {
  const [feed, setFeed] = useState<RoadFeed | null>(null);
  useEffect(() => {
    if (!enabled) return;
    return pollJson<RoadFeed>("/api/traffic", 180_000, next => {
      setFeed(previous => next ?? (previous ? { ...previous, stale: true }
        : { roads: [], fetchedAt: null, stale: false, unavailable: true }));
    });
  }, [enabled]);
  useEffect(() => watchObservation(feed?.fetchedAt, feed?.stale, () => {
    // A new reference updates both the legend and CityMap's redraw effect.
    setFeed(current => current && current === feed ? { ...current, stale: true } : current);
  }), [feed]);
  return feed;
}

// Mounted only in 지금 주변. The shared cache contains public records, never
// home coordinates or the user's nearby subset.
export function IncidentRows({lat, lon}: {lat: number; lon: number}) {
  const [feed, setFeed] = useState<EventFeed | null | undefined>(undefined);
  useEffect(() => pollJson<{events: EventFeed | null}>("/api/its?only=events", 900_000,
    payload => setFeed(payload?.events ?? null)), []);
  useEffect(() => watchObservation(feed?.fetched_at, feed?.stale, () => {
    setFeed(current => current && current === feed ? { ...current, stale: true } : current);
  }), [feed]);
  if (feed === undefined) return null;
  if (!feed) return <p className="small muted">주변 도로 돌발 정보를 불러오지 못했어요.</p>;
  const stale = feed.stale || !feed.fetched_at;
  const incidents = feed.items.map(item => ({
    ...item, distance: Math.round(haversineM(lat, lon, item.lat, item.lon)),
  })).filter(item => item.distance <= 2000).sort((a, b) => a.distance - b.distance).slice(0, 6);
  if (!incidents.length) return null;
  return <>
    {incidents.map((item, index) => (
      <p key={index} className="today-row">{stale ? "이전 돌발 기록" : "돌발"} · {item.distance}m · {[item.road, item.message].filter(Boolean).join(" · ")}</p>
    ))}
    <p className="small muted">{stale && "이전 자료 · "}{formatDateTime(feed.fetched_at)} · 국가교통정보센터</p>
  </>;
}
