import { readFile } from "node:fs/promises";
import path from "node:path";

const DATA_DIR = path.join(process.cwd(), "data");

export const DATA_FILES = [
  "apt_profiles.json",
  "buildings.geojson",
  "bus_routes.json",
  "city_stats.json",
  "dong_stats.json",
  "events.json",
  "facilities.geojson",
  "landuse.geojson",
  "live.json",
  "manifest.json",
  "roads.geojson",
  "scenario_flood.json",
  "scenario_segyo3.json",
  "scenario_traffic.json",
  "stores.json",
  "terrain.json",
  "water.geojson",
  "welfare.json",
] as const;

export type DataFile = (typeof DATA_FILES)[number];

export function isDataFile(name: string): name is DataFile {
  return (DATA_FILES as readonly string[]).includes(name);
}

export async function readDataText(file: DataFile) {
  const text = await readFile(path.join(DATA_DIR, file), "utf8");
  // Do this before both raw and map/gzip serialization. MOLIT contract-date
  // extracts used in the local audit are not official filing-date statistics.
  if (file !== "apt_profiles.json" && file !== "city_stats.json" && file !== "dong_stats.json") return text;
  return JSON.stringify(JSON.parse(text, (key, value) => {
    if (file === "apt_profiles.json" && ["transactions_1y", "joined_with_molit_tx", "note"].includes(key)) return undefined;
    if (key.startsWith("real_estate_") || key.startsWith("apt_sale_")) return undefined;
    return value;
  }));
}

export async function readDataJson<T>(file: DataFile): Promise<T> {
  return JSON.parse(await readDataText(file)) as T;
}

export type EventSource = { publisher: string; url: string; title: string };

export type TwinEvent = {
  title: string;
  category: string;
  published_at_kst: string | null;
  dongs: string[];
  source_type: string;
  sources: EventSource[];
  summary?: string;
  department?: string;
};

export type Office = {
  name: string;
  category?: string;
  address?: string;
  address_source?: string;
  lat?: number | null;
  lon?: number | null;
  dong?: string | null;
  coord_source?: string;
  coord_note?: string;
  hours?: string;
  hours_source?: string;
  phone?: string;
  note?: string;
  url?: string;
};

export type Library = {
  name: string;
  address?: string;
  lat?: number | null;
  lon?: number | null;
  hours?: { weekday?: string; saturday?: string; closed?: string } | null;
  hours_source?: string | null;
};

export type EventsFile = {
  generated_at_kst: string;
  freshness_window_days: number;
  summary_counts: Record<string, unknown>;
  verified_services: {
    emergency_medical: Office[];
    public_night_pharmacy: Office[];
    public_offices: Office[];
    public_offices_note?: string;
    libraries: Library[];
  };
  events: TwinEvent[];
  board_fetch_status?: Record<string, { status: string; items: number }>;
};

export type LiveFile = {
  generated_at_kst: string;
  osan_center: { lat: number; lon: number; kma_grid: { nx: number; ny: number } };
  active_key_free: {
    openmeteo: {
      status: string;
      source: string;
      license: string;
      refresh_cadence: string;
      weather_current: Record<string, number | string>;
      weather_next_12h: Array<Record<string, number | string | null>>;
      air_current: Record<string, number | string>;
    };
  };
  keyed_official_feeds: Record<string, Record<string, unknown>>;
};
