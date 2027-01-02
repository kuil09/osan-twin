"use client";

import { useEffect, useState } from "react";
import { cachedRequest } from "./client-cache";
import { seoulDay } from "../service-day";
import type { ArrivalItem } from "./arrivals";
import type { NextSchedule, StationRoute } from "./bus-schedule";

type Feed = {
  station_id: string;
  status: "ok" | "limited" | "unavailable" | "stale" | "loading";
  checked_at: string | null;
  refresh_at?: string | null;
  arrivals: ArrivalItem[];
  routes?: StationRoute[];
  schedule_date?: string;
  next_schedule?: NextSchedule;
  schedule_day?: string;
  schedule_at?: string;
  timetable_url?: string;
};

const validity = 120_000;
const interval = 30_000;

function validThrough(feed: Feed, now: number) {
  const checked = Date.parse(feed.checked_at ?? "");
  const refresh = Date.parse(feed.refresh_at ?? "");
  if (feed.status !== "ok" || !Number.isFinite(checked) || checked > now + interval) return 0;
  return Math.min(checked + validity, Number.isFinite(refresh) ? refresh : Infinity);
}

function currentFeed(feed: Feed) {
  const now = Date.now();
  if (validThrough(feed, now) > now) return feed;
  if (feed.status === "ok") return { ...feed, arrivals: [], status: "stale" as const };
  return feed.arrivals.length ? { ...feed, arrivals: [] } : feed;
}

function predictions(id: string, detail:boolean) {
  return cachedRequest<Feed>("/api/arrivals?stationId=" + encodeURIComponent(id), 600_000, {
    cache: "no-store", timeoutMs: 12_000, retryMs: interval,
    expiresAt(next, now) {
      if (next.station_id !== id || !Array.isArray(next.arrivals) ||
          !["ok", "limited", "unavailable", "stale"].includes(next.status)) throw new Error("Invalid arrival feed");
      const valid = validThrough(next, now);
      if (valid > now) {
        // The home brief needs a new number at the next prediction minute,
        // never beyond a publisher deadline. Keep the detail view at 30 s.
        const elapsed = Math.max(0, now-Date.parse(next.checked_at!));
        const nextMinute = now + (60_000 - elapsed%60_000);
        return Math.min(detail ? now+interval : nextMinute, valid);
      }
      const refresh = Date.parse(next.refresh_at ?? "");
      if ((next.status === "limited" || next.status === "stale") && Number.isFinite(refresh)) {
        const max = next.status === "limited" ? 600_000 : 90_000;
        return Math.min(now + max, Math.max(now + interval, refresh));
      }
      return now + interval;
    },
  });
}

// One static, day-specific request for the stop and slow-live fallback.
function timetable(id: string, date: string) {
  return cachedRequest<Feed>("/api/arrivals?stationId=" + encodeURIComponent(id) +
    "&only=timetable&day=" + date, 3600_000, {
    expiresAt(data, now) {
      if (data.station_id !== id || data.schedule_date !== date || !Array.isArray(data.routes)) {
        throw new Error("Invalid timetable");
      }
      return now + 3600_000;
    },
  }).pending;
}

export function useArrivals(stationId?: string, showJourney = false) {
  const [feed, setFeed] = useState<Feed>();
  const [details, setDetails] = useState<Feed>();
  const day = seoulDay(new Date()).date;
  useEffect(() => {
    if (!stationId || !showJourney) return;
    let active = true;
    let loading = false;
    const load = () => {
      if (document.hidden || loading || day !== seoulDay(new Date()).date) return;
      loading = true;
      void timetable(stationId, day).then(data => {
        if (active && data.routes?.length) setDetails(data);
      }).catch(() => { loading = false; });
    };
    load();
    document.addEventListener("visibilitychange", load);
    return () => {
      active = false;
      document.removeEventListener("visibilitychange", load);
    };
  }, [stationId, showJourney, day]);

  useEffect(() => {
    setFeed(undefined);
    if (!stationId) return;
    const id = stationId;
    let generation = 0;
    let timer = 0;
    let expiry = 0;
    let fallback = 0;
    let local = 0;
    let timetableDay = "";

    // The fallback reads only bundled data, never a second GBIS request.
    async function localTimetable() {
      const date = seoulDay(new Date()).date;
      if (document.hidden || timetableDay === date) return;
      const token = ++local;
      try {
        const data = await timetable(id, date);
        if (token !== local || document.hidden || !data.routes?.length || date !== seoulDay(new Date()).date) return;
        timetableDay = date;
        setFeed(prev => {
          const live = prev?.station_id === id ? currentFeed(prev) : undefined;
          return { ...data, station_id: id, status: live?.status ?? "loading",
            arrivals: live?.arrivals ?? [], checked_at: live?.checked_at ?? null, refresh_at: live?.refresh_at };
        });
      } catch {
        // The official stop search is always available in BusPanel.
      }
    }

    const load = async () => {
      if (document.hidden) return;
      const token = ++generation;
      const entry = predictions(id, showJourney);
      fallback = window.setTimeout(localTimetable, 1500);
      try {
        const next = await entry.pending;
        if (token !== generation || document.hidden) return;
        local++;
        timetableDay = next.schedule_date ?? "";
        window.clearTimeout(expiry);
        const current = currentFeed(next);
        setFeed(current);
        if (current.status === "ok") {
          const remaining = validThrough(current, Date.now()) - Date.now();
          expiry = window.setTimeout(() => {
            setFeed(prev => prev?.station_id === id ? currentFeed(prev) : prev);
          }, Math.max(0, remaining));
        }
        if (timetableDay && timetableDay !== seoulDay(new Date()).date) void localTimetable();
      } catch {
        if (token !== generation || document.hidden) return;
        // Never substitute a previous prediction for a failed refresh.
        setFeed(prev => ({
          ...(prev?.station_id === id ? prev : {}), station_id: id,
          status: "unavailable", arrivals: [], checked_at: null,
        }));
        void localTimetable();
      } finally {
        if (token === generation) {
          window.clearTimeout(fallback);
          if (!document.hidden) {
            const remaining = Math.min(entry.expiresAt - Date.now(), 2_147_483_647);
            timer = window.setTimeout(load, Math.max(0, remaining));
          }
        }
      }
    };

    function pause() {
      // Invalidate only this subscriber. Other views and immediate remounts
      // still share the bounded network request and its original deadline.
      generation++;
      local++;
      window.clearTimeout(timer);
      window.clearTimeout(fallback);
    }
    function visibility() {
      pause();
      if (!document.hidden) {
        setFeed(prev => prev && currentFeed(prev));
        void load();
      }
    }
    void load();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      pause();
      window.clearTimeout(expiry);
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [stationId, showJourney]);

  // During a platform switch React renders before effect cleanup.
  const current = feed && feed.station_id === stationId ? currentFeed(feed) : undefined;
  const full = showJourney && details?.station_id === stationId && details?.schedule_date === day ? details : undefined;
  const schedule = full ?? (current?.schedule_date && current.schedule_date !== day ? undefined : current);
  return {
    arrivals: current?.arrivals ?? [],
    arrivalStatus: current?.status ?? (stationId ? "loading" : ""),
    arrivalAt: current?.checked_at ?? null,
    routes: schedule?.routes ?? [],
    scheduleDate: schedule?.schedule_date,
    tomorrow: schedule?.next_schedule,
    scheduleDay: schedule?.schedule_day,
    scheduleAt: schedule?.schedule_at,
    timetableUrl: schedule?.timetable_url ?? "https://gbis.go.kr/gbis2014/schBus.action",
  };
}
