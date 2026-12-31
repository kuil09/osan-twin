import { isLocalShop } from "@/lib/public-exposure";
import schedules from "@/lib/live/restaurant-hours.json";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { readDataJson } from "@/lib/data";
import { haversineM } from "@/lib/format";
import { articleTime, loadNeighborhood, type LifeRecord } from "@/lib/local-data";
import { libraryHours, medicalHours, openState, activity, type Activity, type HoursMap } from "@/lib/live/hours";
import branches from "./map/municipal-libraries.json";
import { refreshedNotices, refreshedCheckedAt } from "@/lib/live/local-refresh";
import { stationTimetable } from "@/lib/live/bus-schedule";
import { loadRelayStops } from "@/lib/osan-stops";

type PlaceItem = {
  id: string;
  name: string;
  addr: string;
  tel?: string;
  lat: number;
  lon: number;
  hours: HoursMap;
  category?: string;
};

type PlaceFile = {
  collected_at: string;
  source?: string;
  items: PlaceItem[];
};

export type NearbyPlace = {
  profile?: LifeRecord["profile"];
  id: string;
  kind: "pharmacy" | "clinic" | "library" | "shop";
  name: string;
  addr: string;
  tel?: string;
  lat: number | null;
  lon: number | null;
  dist_m: number | null;
  open: boolean | null;
  closing_soon: boolean;
  closes_at: string | null;
  activity?: Activity;
  hours?: HoursMap;
  breaks?: HoursMap;
  hours_text?: string | null;
  traits?: string[];
  child_ok?: boolean | null;
  source: string;
  url?: string | null;
  checked_at: string;
  summary?: string;
};

export type NearbyStop = {
  direction?: string;
  station_id: string;
  name: string;
  lat: number;
  lon: number;
  dist_m: number;
  routes: Array<{ id: string; route_no: string; is_village: boolean }>;
};

function withRefresh(items: LifeRecord[]) {
  return items.map(item => ({
    ...item,
    checked_at: refreshedCheckedAt(item.id, item.checked_at),
  }));
}

export async function nearbyAround(lat: number, lon: number, radiusM = 900, dong = "") {
  const [pharmacies, clinics, events, relayStops, neighborhood] = await Promise.all([
    readFile(path.join(process.cwd(), "data", "pharmacies.json"), "utf8").then(text => JSON.parse(text) as PlaceFile),
    readFile(path.join(process.cwd(), "data", "clinics.json"), "utf8").then(text => JSON.parse(text) as PlaceFile),
    readDataJson<{
      generated_at_kst: string;
      events: Array<{ title: string; category: string; published_at_kst: string | null; dongs: string[]; sources: Array<{ publisher: string; url: string; title: string }>; summary?: string }>;
      verified_services?: { libraries?: Array<{ name: string; address?: string; lat?: number | null; lon?: number | null; hours?: { weekday?: string; saturday?: string; closed?: string } | null; hours_source?: string | null }> };
    }>("events.json"),
    loadRelayStops(),
    loadNeighborhood(undefined, refreshedNotices()),
  ]);
  const pilot = neighborhood.pilot;
  const pilotLat = pilot?.center?.lat ?? pilot?.lat;
  const pilotLon = pilot?.center?.lon ?? pilot?.lon;
  const nearPilot = Boolean(
    pilotLat != null &&
      pilotLon != null &&
      haversineM(lat, lon, pilotLat, pilotLon) <= Math.max(pilot?.radius_m ?? 1200, 1200),
  );
  const radius = nearPilot ? Math.max(radiusM, pilot?.radius_m ?? radiusM) : radiusM;

  const now = new Date();
  const places: NearbyPlace[] = [];
  const pushPlaces = (file: PlaceFile, kind: "pharmacy" | "clinic") => {
    for (const item of file.items) {
      if (!Number.isFinite(item.lat) || !Number.isFinite(item.lon)) continue;
      const dist = haversineM(lat, lon, item.lat, item.lon);
      if (dist > radius) continue;
      const hours = medicalHours(item.hours);
      const state = openState(hours, now);
      places.push({
        id: item.id,
        kind,
        name: item.name,
        addr: item.addr,
        tel: item.tel,
        lat: item.lat,
        lon: item.lon,
        dist_m: Math.round(dist),
        open: state.open,
        closing_soon: state.closingSoon,
        closes_at: state.closesAt,
        hours, activity: activity(state,kind),
        source: kind === "pharmacy" ? "국립중앙의료원 약국" : "국립중앙의료원 병·의원",
        checked_at: file.collected_at,
      });
    }
  };
  pushPlaces(pharmacies, "pharmacy");
  pushPlaces(clinics, "clinic");
  for (const library of events.verified_services?.libraries ?? []) {
    if (library.lat == null || library.lon == null) continue;
    const dist = haversineM(lat, lon, library.lat, library.lon);
    if (dist > radius) continue;
    const hours = libraryHours(library.hours, now, library.name);
    const state = openState(hours, now);
    places.push({
      id: library.name,
      kind: "library", hours, activity: activity(state,"library"),
      name: library.name,
      addr: library.address ?? "",
      tel: branches.find(b => b.name === library.name)?.phone,
      lat: library.lat,
      lon: library.lon,
      dist_m: Math.round(dist),
      open: state.open,
      closing_soon: state.closingSoon,
      closes_at: state.closesAt,
      source: "오산시 도서관 자료실 운영시간",
      checked_at: events.generated_at_kst,
    });
  }

  const lifePlaces: NearbyPlace[] = neighborhood.places.filter(isLocalShop).map((shop) => {
    const dist =
      shop.lat != null && shop.lon != null ? Math.round(haversineM(lat, lon, shop.lat, shop.lon)) : null;
    const schedule = schedules.find(item => item.id === shop.id);
    const state = schedule && openState(schedule.hours, now, schedule.breaks);
    return {
      id: shop.id,
      kind: "shop" as const,
      name: shop.title,
      addr: shop.address,
      tel: shop.phone || undefined,
      lat: shop.lat,
      lon: shop.lon,
      dist_m: dist,
      open: state?.open ?? null,
      closing_soon: state?.closingSoon ?? false,
      closes_at: state?.closesAt ?? null,
      hours: schedule?.hours,
      activity: state ? activity(state,"shop") : undefined,
      breaks: schedule?.breaks,
      hours_text: shop.hours_text,
      traits: shop.traits,
      child_ok: shop.child_ok,
      source: shop.source,
      url: shop.url,
      checked_at: shop.checked_at,
      summary: shop.summary, profile:shop.profile,
    };
  });
  for (const shop of lifePlaces) {
    if (shop.lat == null || shop.lon == null) continue;
    if ((shop.dist_m ?? Infinity) > radius) continue;
    places.push(shop);
  }
  places.sort((a, b) => (a.dist_m ?? 999999) - (b.dist_m ?? 999999));

  const candidates: Array<{ stop: (typeof relayStops.stops)[number]; dist: number }> = [];
  const routeHits = new Map<string, { id: string; route_no: string; is_village: boolean; dist: number }>();
  for (const stop of relayStops.stops) {
    const dist = haversineM(lat, lon, stop.lat, stop.lon);
    candidates.push({ stop, dist });
    if (dist <= radius) {
      for (const route of stop.routes) {
        const prev = routeHits.get(route.id);
        if (!prev || dist < prev.dist) routeHits.set(route.id, { id: route.id, route_no: route.route_no, is_village: route.is_village, dist });
      }
    }
  }
  // Preserve the nearest stop even outside the local radius. Reserve room
  // for its opposite platform in busy areas; station IDs identify direction.
  candidates.sort((a, b) => a.dist - b.dist);
  const local = candidates.filter((s, i) => i === 0 || s.dist <= radiusM);
  const selected = local.slice(0, 6);
  const opposite = local.find(({ stop }, i) => i > 0 && stop.name === local[0].stop.name &&
    haversineM(stop.lat, stop.lon, local[0].stop.lat, local[0].stop.lon) <= 120);
  if (opposite && !selected.includes(opposite)) selected[5] = opposite;
  const stops: NearbyStop[] = await Promise.all(selected.map(async ({ stop, dist }) => {
    // Local shapes only. Do not spend a real-time arrival call on each choice.
    const timetable = await stationTimetable(stop.station_id);
    const next = new Map<string, number>();
    for (const { next_stop } of timetable?.routes ?? []) {
      if (next_stop) next.set(next_stop, (next.get(next_stop) ?? 0) + 1);
    }
    const direction = [...next].sort((a, b) => b[1] - a[1])[0]?.[0];
    return { ...stop, dist_m: Math.round(dist), direction };
  }));
  // 같은 정류장에서는 마을버스부터 보여 주고 위치 조회는 기존 3개 노선으로 제한한다.
  const nearbyRoutes = [...routeHits.values()]
    .sort((a, b) => a.dist - b.dist || Number(b.is_village) - Number(a.is_village))
    .slice(0, 3);

  const localDong = dong.trim();
  const cityEvents = events.events
    .filter((event) => {
      if (!localDong) return true;
      return event.dongs.some((name) => name.includes(localDong) || name.includes("오산시 전체") || name.includes("전체"));
    })
    .slice(0, 8)
    .map((event) => ({
      title: event.title,
      category: event.category,
      published_at: articleTime(event.published_at_kst, events.generated_at_kst),
      dongs: event.dongs,
      source: event.sources[0]?.publisher ?? "",
      url: event.sources[0]?.url ?? "",
      summary: event.summary ?? "",
    }));

  const listed = places.slice(0, 36);
  for (const kind of ["pharmacy", "clinic", "library", "shop"] as const) {
    const closest = places.find((place) => place.kind === kind);
    if (closest && !listed.some((place) => place.id === closest.id)) listed.push(closest);
  }

  const openPlaces = places.filter(place => place.open);
  const highlights = openPlaces.slice(0, 12);
  for (const kind of ["pharmacy", "shop"] as const) {
    const closest = openPlaces.find(place => place.kind === kind);
    if (closest && !highlights.includes(closest)) highlights.push(closest);
  }
  const localEvents = withRefresh(neighborhood.events);
  const lifePlacesOut = lifePlaces.slice().sort((a,b) => (a.dist_m ?? Infinity) - (b.dist_m ?? Infinity));

  return {
    pilot,
    places: listed,
    life_places: lifePlacesOut,
    open_places: highlights,
    stop: stops[0] ?? null,
    stops,
    routes: nearbyRoutes,
    events: cityEvents,
    local_events: localEvents,
    life: {
      programs: neighborhood.programs,
      waste: neighborhood.waste,
      roads: neighborhood.roads,
      businesses: neighborhood.businesses,
      source: "오산시 생활정보",
      generated_at: neighborhood.generated_at,
    },
    changes: neighborhood.changes,
    checked_at: pharmacies.collected_at,
  };
}
