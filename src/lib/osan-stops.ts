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

export async function loadRelayStops() {
  if (cache) return cache;
  cache = JSON.parse(await readFile(path.join(process.cwd(), "data", "osan_relay_stops.json"), "utf8")) as StopFile;
  return cache;
}

export async function isRelayOsanStop(stationId: string) {
  const file = await loadRelayStops();
  return file.stops.some((stop) => stop.station_id === stationId);
}
