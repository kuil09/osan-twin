import { readFile } from "node:fs/promises";
import path from "node:path";

import catalog from "./osan-catalog.json";
import { publicBuildingName, publicCatalog, publicFacilities, publicStores, storeCounts } from "./public-exposure";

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

// Only cache the filtered serialization of immutable bundled files. Each caller of
// readDataJson still receives its own object, including on concurrent requests.
const published = new Map<DataFile, Promise<string>>();
const filtered = new Set<DataFile>([
  "stores.json", "city_stats.json", "buildings.geojson", "facilities.geojson", "dong_stats.json", "manifest.json",
]);

async function publish(file: DataFile) {
  const data = JSON.parse(await readFile(path.join(DATA_DIR, file), "utf8"));
  switch (file) {
    case "stores.json":
      return JSON.stringify(publicStores(data));
    case "city_stats.json": {
      const { rows } = await readDataJson<ReturnType<typeof publicStores>>("stores.json");
      Object.assign(data.commercial_stores_2026_09, storeCounts(rows));
      for (const section of data.city_overview) {
        if (section.summary) section.summary = section.summary.replace(/숙박 및 음식점업\([\d.]+%\),\s*/g, "");
      }
      break;
    }
    case "buildings.geojson":
      for (const { properties } of data.features) {
        if (properties.n) properties.n = publicBuildingName(properties.n);
      }
      break;
    case "facilities.geojson":
      data.features = publicFacilities(data.features, publicCatalog(catalog.items));
      break;
    case "dong_stats.json": {
      type Feature = { properties: { hd: string; t: string } };
      const { features } = await readDataJson<{ features: Feature[] }>("facilities.geojson");
      for (const { properties } of data.features) {
        delete properties.facilities.goodprice_store;
        for (const key of ["indoor_playground", "sports_facility"]) {
          properties.facilities[key] = features.filter(({ properties: p }) => p.t === key && p.hd === properties.name).length;
        }
      }
      break;
    }
    case "manifest.json":
      delete data.ko_labels.facility_types.goodprice_store;
      break;
  }
  return JSON.stringify(data);
}

export async function readDataText(file: DataFile) {
  if (!filtered.has(file)) return readFile(path.join(DATA_DIR, file), "utf8");
  const pending = published.get(file);
  if (pending) return pending;
  const result = publish(file).catch(error => {
    published.delete(file);
    throw error;
  });
  published.set(file, result);
  return result;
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
