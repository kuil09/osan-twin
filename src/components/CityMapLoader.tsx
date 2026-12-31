"use client";

import { cityMarkers, type CityLife } from "@/lib/map/city-markers";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import type { HomeMarker } from "@/components/CityMap";

const CityMap = dynamic(() => import("@/components/CityMap").then((mod) => mod.CityMap), {
  ssr: false,
  loading: () => <p className="page">3D 지도를 불러오는 중입니다.</p>,
});

export function CityMapLoader() {
  const [markers, setMarkers] = useState<HomeMarker[]>([]);

  useEffect(() => {
    let stop = false;
    void fetch("/api/life").then(async (response) => {
      if (!response.ok || stop) return;
      const payload = await response.json() as CityLife;
      if (!stop) setMarkers(cityMarkers(payload));
    });
    return () => {
      stop = true;
    };
  }, []);

  return <CityMap markers={markers} />;
}
