import { readFile } from "node:fs/promises";
import path from "node:path";
import terminals from "./live/bus-terminals.json";

export type RelayStop = {
  station_id: string;
  name: string;
  lat: number;
  lon: number;
  routes: Array<{ id: string; route_no: string; is_village: boolean }>;
};

type StopFile = { collected_at: string; stops: RelayStop[] };

let cache: StopFile | null = null;

// GBIS retains non-boarding waypoints for tracing the route. Only the
// passenger-facing index is filtered, never the stored paths.
export function isBoardingStop(stop: { name: string }) {
  return !stop.name.includes("미정차");
}

// Derived from complete bus_shapes paths, checked for drift in check-bus-arrivals.
// This small index avoids loading all 137 route geometries on a cold start.
const endings: Record<string, string[] | undefined> = terminals;
export function isFinalOnly(stationId:string, routeId:string) {
  return endings[stationId]?.includes(routeId) ?? false;
}

export async function loadRelayStops() {
  if (cache) return cache;
  const raw = JSON.parse(await readFile(path.join(process.cwd(), "data", "osan_relay_stops.json"), "utf8")) as StopFile;
  const stops = raw.stops.filter(isBoardingStop).flatMap(stop => {
    const routes = stop.routes.filter(route => !isFinalOnly(stop.station_id,route.id));
    return routes.length ? [{...stop,routes}] : [];
  });
  cache = { ...raw, stops };
  return cache;
}

export async function isRelayOsanStop(stationId: string) {
  const file = await loadRelayStops();
  return file.stops.some((stop) => stop.station_id === stationId);
}
