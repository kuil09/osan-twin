import { appTitle,appDescription,socialMeta,selectedPublicPlace,sharedMetadata,type SharedQuery } from "@/lib/shared-page";
import { publicOrigin } from "@/lib/share";
import apartmentNames from "@/lib/apt-review.json";
import { safetyEndpoint } from "@/lib/live/safety-relay";
import { communityEnabled, localReview } from "@/lib/community-mode";
import { HomeApp } from "@/components/HomeApp";
import { readDataJson } from "@/lib/data";
import { mapFileUrl } from "@/lib/map/initial-files";
import { homePoint, loadPilot } from "@/lib/local-data";
import { getSnapshotWeather } from "@/lib/live/openmeteo";

export const dynamic = "force-dynamic";

// The home map is a dynamic chunk. Give its largest layer a head start
// without making the smaller files compete with the controls. A static
// script avoids requesting a gzip archive in a browser that needs JSON.
// Share URLs should prioritise their panel, and other pages need no map.
const preloadBuildingLayer = [
  'if (location.pathname === "/" && !location.hash && !location.search && typeof DecompressionStream !== "undefined") {',
  'const layer = document.createElement("link");',
  'layer.rel="preload";layer.as="fetch";layer.crossOrigin="anonymous";layer.fetchPriority="low";layer.referrerPolicy="no-referrer";',
  `layer.href=${JSON.stringify(mapFileUrl("buildings.geojson", true))};`,
  'document.head.appendChild(layer);',
  '}',
].join("");

export async function generateMetadata(props:SharedQuery) {
  const place=await selectedPublicPlace(props);
  return place ? sharedMetadata(place) : socialMeta(appTitle,appDescription,publicOrigin+"/");
}

export default async function HomePage(props:SharedQuery) {
  const shared=await selectedPublicPlace(props);
  const [live, apts, pilot] = await Promise.all([
    getSnapshotWeather(),
    readDataJson<{
      complexes: Array<{
        name: string;
        address: string;
        haengjeong_dong: string;
        beopjeong_dong: string;
        lat: number | null;
        lon: number | null;
        accessibility_straight_line_m?: Record<string, { dist_m: number } | null>;
      }>;
    }>("apt_profiles.json"),
    loadPilot(),
  ]);
  const liveFile = await readDataJson<{ osan_center: { lat: number; lon: number } }>("live.json");
  const point = homePoint(pilot);
  const fallback = point
    ? point
    : { lat: liveFile.osan_center.lat, lon: liveFile.osan_center.lon, name: "오산", dong: "" };

  return <>
    <script dangerouslySetInnerHTML={{__html:preloadBuildingLayer}} />
    <HomeApp
      shared={shared}
      communityEnabled={communityEnabled}
      localReview={localReview}
      safetyEnabled={!!safetyEndpoint()}
      weather={live.weather}
      fallback={fallback}
      apartments={apts.complexes.map((item) => ({
        name: item.name,
        address: item.address,
        dong: item.haengjeong_dong,
        legal: item.beopjeong_dong,
        alias: apartmentNames.rows.find(row => row.name===item.name &&
          (row.status==="confirmed" || row.status==="searchName") && row.query!==item.name)?.query,
        lat: item.lat,
        lon: item.lon,
        school: item.accessibility_straight_line_m?.nearest_school?.dist_m,
        clinic: item.accessibility_straight_line_m?.nearest_hospital?.dist_m,
        library: item.accessibility_straight_line_m?.nearest_library?.dist_m,
      }))}
    />
  </>;
}
