"use client";

import { useEffect, useState } from "react";
import { formatDateTime, haversineM } from "@/lib/format";
import { pollJson } from "@/lib/live/client-cache";
import { itsExpiresAt, TRAFFIC_RECHECK_LIMIT, trafficPollBy } from "@/lib/live/traffic-time";
import { isTrafficFresh } from "@/lib/map/traffic-lines";
import { watchObservation } from "@/lib/live/watch-observation";
export { Traffic, TrafficBar } from "./TrafficControls";

export type RoadFeed = { roads: {road:string;speed:number}[]; fetchedAt:string|null; unavailable:boolean; stale:boolean; retryAt?:number };
type EventFeed = {
  fetched_at: string | null; stale?: boolean;
  items: Array<{ road: string; message: string; lat: number; lon: number }>;
};

export function useTraffic(enabled: boolean) {
  const [feed, setFeed] = useState<RoadFeed | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const empty = { roads: [], fetchedAt: null, stale: false, unavailable: true };
    return pollJson<RoadFeed>("/api/traffic", TRAFFIC_RECHECK_LIMIT, next => {
      setFeed(previous => {
        if (isTrafficFresh(next) && (!isTrafficFresh(previous) ||
            itsExpiresAt(next?.fetchedAt) >= itsExpiresAt(previous?.fetchedAt))) return next;
        return isTrafficFresh(previous) ? previous : empty;
      });
    }, 60_000, undefined, trafficPollBy);
  }, [enabled]);
  useEffect(() => watchObservation(feed?.fetchedAt, feed?.stale, () => {
    // A new reference updates both the legend and CityMap's redraw effect.
    setFeed(current => current && current === feed ? { ...current, stale: true, roads: [] } : current);
  }), [feed]);
  return feed;
}

// Mounted only in 생활편의. The shared cache contains public records, never
// home coordinates or the user's nearby subset.
export function IncidentRows({lat, lon}: {lat: number; lon: number}) {
  const [feed, setFeed] = useState<EventFeed | null | undefined>(undefined);
  useEffect(() => pollJson<{events: EventFeed | null}>("/api/its?only=events", 180_000, payload => {
    setFeed(previous => {
      const next = payload?.events;
      const now = Date.now();
      if (next && !next.stale && itsExpiresAt(next.fetched_at, now) > now &&
          itsExpiresAt(next.fetched_at, now) >= itsExpiresAt(previous?.fetched_at, now)) return next;
      return itsExpiresAt(previous?.fetched_at, now) > now ? previous : null;
    });
  }, 60_000, data => !data.events || !!data.events.stale, data => itsExpiresAt(data.events?.fetched_at) - 30_000), []);
  useEffect(() => watchObservation(feed?.fetched_at, feed?.stale, () => {
    setFeed(current => current && current === feed ? null : current);
  }), [feed]);
  if (feed === undefined) return null;
  if (!feed || feed.stale || itsExpiresAt(feed.fetched_at) <= Date.now()) return null;
  const incidents = feed.items.map(item => ({
    ...item, distance: Math.round(haversineM(lat, lon, item.lat, item.lon)),
  })).filter(item => item.distance <= 2000).sort((a, b) => a.distance - b.distance).slice(0, 6);
  if (!incidents.length) return null;
  return <>
    {incidents.map((item, index) => (
      <p key={index} className="today-row">돌발 · {item.distance}m · {[item.road, item.message].filter(Boolean).join(" · ")}</p>
    ))}
    <p className="small muted">{formatDateTime(feed.fetched_at)} · 국가교통정보센터</p>
  </>;
}
