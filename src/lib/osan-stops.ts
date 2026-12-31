import { readFile } from "node:fs/promises";
import path from "node:path";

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

export async function loadRelayStops() {
  if (cache) return cache;
  const raw = JSON.parse(await readFile(path.join(process.cwd(), "data", "osan_relay_stops.json"), "utf8")) as StopFile;
  cache = { ...raw, stops: raw.stops.filter(isBoardingStop) };
  return cache;
}

export async function isRelayOsanStop(stationId: string) {
  const file = await loadRelayStops();
  return file.stops.some((stop) => stop.station_id === stationId);
}
