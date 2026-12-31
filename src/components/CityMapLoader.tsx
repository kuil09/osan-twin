"use client";

import { isDining } from "@/lib/public-exposure";

import { useEffect, useState } from "react";
import { clayIcon, lifeIcon } from "@/lib/clay-icons";
import dynamic from "next/dynamic";
import type { HomeMarker } from "@/components/CityMap";

const CityMap = dynamic(() => import("@/components/CityMap").then((mod) => mod.CityMap), {
  ssr: false,
  loading: () => <p className="page">3D 지도를 불러오는 중입니다.</p>,
});

type LifeItem = {
  kind: string;
  category?: string;
  id: string;
  title: string;
  summary: string;
  place: string;
  address: string;
  lat: number | null;
  lon: number | null;
  source: string;
  url: string | null;
  start: string | null;
  end: string | null;
  deadline: string | null;
};

function when(item: LifeItem) {
  return [item.start, item.end && item.end !== item.start ? item.end : "", item.deadline ? `마감 ${item.deadline}` : ""]
    .filter(Boolean)
    .join(" · ");
}

export function CityMapLoader() {
  const [markers, setMarkers] = useState<HomeMarker[]>([]);

  useEffect(() => {
    let stop = false;
    void fetch("/api/life").then(async (response) => {
      if (!response.ok || stop) return;
      const payload = await response.json() as { events: LifeItem[]; places: LifeItem[]; changes: LifeItem[]; programs: LifeItem[]; roads: LifeItem[]; waste: LifeItem[]; businesses: LifeItem[] };
      if (stop) return;
      const next: HomeMarker[] = [];
      for (const item of payload.places) {
        if (item.id === 'pl-001') continue;
        if (item.lat == null || item.lon == null || isDining(item)) continue;
        next.push({
          id: item.id,
          kind: "life",
          lat: item.lat,
          lon: item.lon,
          label: item.title,
          image: clayIcon(lifeIcon(item)),
          lines: [item.address, item.summary, item.source].filter(Boolean),
          href: item.url ?? undefined,
        });
      }
      for (const item of [...payload.events, ...payload.changes, ...payload.programs, ...payload.roads, ...payload.waste, ...payload.businesses]) {
        if (item.lat == null || item.lon == null || isDining(item)) continue;
        next.push({
          id: item.id,
          kind: "event",
          lat: item.lat,
          lon: item.lon,
          label: item.title,
          image: clayIcon(lifeIcon(item)),
          lines: [item.title, when(item), item.place, item.summary, item.source].filter(Boolean),
          href: item.url ?? undefined,
        });
      }
      setMarkers(next);
    });
    return () => {
      stop = true;
    };
  }, []);

  return <CityMap markers={markers} />;
}
