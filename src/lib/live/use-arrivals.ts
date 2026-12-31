"use client";

import { useEffect, useState } from "react";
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

export function useArrivals(stationId?: string) {
  const [feed, setFeed] = useState<Feed>();

  useEffect(() => {
    if (!stationId) {
      setFeed(undefined);
      return;
    }
    const id = stationId;
    let active = true;
    let timer = 0;
    let expiry = 0;
    let request: AbortController | null = null;

    const url = "/api/arrivals?stationId=" + encodeURIComponent(id);
    let local: AbortController | null = null;
    let timetableDay = "";
    // A slow live request must not hold up today's and tomorrow's departures.
    // This fallback reads only bundled data, never a second GBIS request.
    async function localTimetable() {
      if (!active || document.hidden || local || timetableDay === seoulDay(new Date()).date) return;
      const controller = new AbortController();
      local = controller;
      const deadline = window.setTimeout(() => controller.abort(), 5000);
      try {
        const response = await fetch(url + "&only=timetable", { signal: controller.signal, cache: "no-store" });
        if (!response.ok) return;
        const data: Feed = await response.json();
        if (!active || controller.signal.aborted || data.station_id !== id ||
            data.schedule_date !== seoulDay(new Date()).date || !data.routes?.length) return;
        timetableDay = data.schedule_date;
        setFeed(prev => ({
          ...data, station_id: id, status: prev?.status ?? "loading", arrivals: [], checked_at: null,
        }));
      } catch {
        // The official stop search is always available in BusPanel.
      } finally {
        window.clearTimeout(deadline);
        if (local === controller) local = null;
      }
    }

    const load = async () => {
      if (document.hidden || !active || request) return;
      const controller = new AbortController();
      request = controller;
      const fallback = window.setTimeout(localTimetable, 1500);
      const deadline = window.setTimeout(() => controller.abort(), 12_000);
      let delay = 30_000;
      try {
        const response = await fetch(url, {
          signal: controller.signal, cache: "no-store",
        });
        if (!response.ok) throw new Error();
        const next: Feed = await response.json();
        if (!active || request !== controller) return;
        if (controller.signal.aborted || next.station_id !== id || !Array.isArray(next.arrivals)) throw new Error();
        local?.abort();
        timetableDay = next.schedule_date ?? "";
        const age = Date.now() - Date.parse(next.checked_at ?? "");
        const fresh = next.status === "ok" && age >= -30_000 && age < validity;
        window.clearTimeout(expiry);
        if (fresh) {
          setFeed(next);
          expiry = window.setTimeout(() => {
            setFeed(prev => prev === next ? { ...prev, arrivals: [], status: "stale" } : prev);
          }, validity - age);
        } else {
          setFeed({ ...next, arrivals: [], status: next.status === "ok" ? "stale" : next.status });
          if ((next.status === "limited" || next.status === "stale") && next.refresh_at) {
            // A stop's adaptive relay period may shorten. Recheck a stale
            // sample at least every 90s, without hammering the relay.
            const max = next.status === "limited" ? 600_000 : 90_000;
            delay = Math.min(max, Math.max(delay, Date.parse(next.refresh_at) - Date.now() || delay));
          }
        }
      } catch {
        if (!active || request !== controller) return;
        void localTimetable();
        // Keep the local timetable through a failed refresh of this platform only.
        setFeed(prev => ({
          ...(prev?.station_id === id ? prev : {}), station_id: id,
          status: "unavailable", arrivals: [], checked_at: null,
        }));
      } finally {
        window.clearTimeout(deadline);
        window.clearTimeout(fallback);
        if (request === controller) {
          request = null;
          if (active && !document.hidden) timer = window.setTimeout(load, delay);
        }
      }
    };

    function pause() {
      window.clearTimeout(timer);
      window.clearTimeout(expiry);
      local?.abort();
      local = null;
      request?.abort();
      request = null;
    }
    function visibility() {
      pause();
      if (!document.hidden) {
        setFeed(prev => prev && { ...prev, status: "loading", arrivals: [], checked_at: null });
        void load();
      }
    }
    setFeed(undefined);
    void load();
    document.addEventListener("visibilitychange", visibility);
    return () => {
      active = false;
      pause();
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [stationId]);

  // During a platform switch React renders before effect cleanup.
  const current = feed?.station_id === stationId ? feed : undefined;
  return {
    arrivals: current?.arrivals ?? [],
    arrivalStatus: current?.status ?? (stationId ? "loading" : ""),
    arrivalAt: current?.checked_at ?? null,
    routes: current?.routes ?? [],
    scheduleDate: current?.schedule_date,
    tomorrow: current?.next_schedule,
    scheduleDay: current?.schedule_day,
    scheduleAt: current?.schedule_at,
    timetableUrl: current?.timetable_url ?? "https://gbis.go.kr/gbis2014/schBus.action",
  };
}
