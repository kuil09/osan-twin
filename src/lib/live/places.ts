import schedules from "./restaurant-hours.json";
import { loadNeighborhood } from "@/lib/local-data";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { fetchGatewayText, sanitizeError } from "@/lib/live/sanitize";
import { dataGoKrKey } from "@/lib/live/keys";
import { dataProxyBase, proxyUrl } from "@/lib/live/proxy";
import { dataGoKrUrl, gatewayCode } from "@/lib/live/service-key";
import { libraryHours, medicalHours, openState, activity, type HoursMap } from "@/lib/live/hours";
import branches from "../map/municipal-libraries.json";

const DATA = path.join(process.cwd(), "data");
const DAY_MS = 24 * 60 * 60 * 1000;

type Place = {
  id: string;
  name: string;
  addr: string;
  tel: string;
  lat: number;
  lon: number;
  hours: HoursMap;
  category?: string;
};

type PlaceFile = {
  collected_at: string;
  open_now_spec: { holidays: string[] };
  items: Place[];
};

type Library = {
  name: string;
  address?: string;
  lat?: number | null;
  lon?: number | null;
  hours?: { weekday?: string; saturday?: string; closed?: string } | null;
};

let pharmacies: PlaceFile | null = null;
let clinics: PlaceFile | null = null;
let refreshedAt = 0;
let refreshJob: Promise<void> | null = null;

function keyOf() {
  if (dataProxyBase()) return "";
  return dataGoKrKey();
}

function canRefreshPlaces() {
  return Boolean(keyOf() || dataProxyBase());
}

async function readPlaces(file: string) {
  return JSON.parse(await readFile(path.join(DATA, file), "utf8")) as PlaceFile;
}

function xmlItems(text: string) {
  return [...text.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((match) => match[1]);
}

function xmlField(block: string, name: string) {
  const match = block.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return match ? match[1].trim() : "";
}

function hhmm(value: string) {
  const digits = value.replace(/\.0$/, "").replace(/\D/g, "");
  if (!digits) return "";
  return digits.padStart(4, "0").slice(-4);
}

function hoursFromDuty(block: string): HoursMap {
  const hours: HoursMap = {};
  for (let day = 1; day <= 8; day += 1) {
    const start = hhmm(xmlField(block, `dutyTime${day}s`));
    const end = hhmm(xmlField(block, `dutyTime${day}c`));
    const key = day === 8 ? "holiday" : String(day);
    hours[key] = start && end ? `${start}-${end}` : null;
  }
  return hours;
}

function parseItems(text: string, clinic: boolean): Place[] {
  const blocks = text.trim().startsWith("{")
    ? (() => {
        const payload = JSON.parse(text) as { response?: { body?: { items?: { item?: Record<string, unknown> | Array<Record<string, unknown>> } } } };
        const raw = payload.response?.body?.items?.item;
        const rows = !raw ? [] : Array.isArray(raw) ? raw : [raw];
        return rows.map((row) => {
          const hours: HoursMap = {};
          for (let day = 1; day <= 8; day += 1) {
            const start = hhmm(String(row[`dutyTime${day}s`] ?? ""));
            const end = hhmm(String(row[`dutyTime${day}c`] ?? ""));
            hours[day === 8 ? "holiday" : String(day)] = start && end ? `${start}-${end}` : null;
          }
          return {
            id: String(row.hpid ?? ""),
            name: String(row.dutyName ?? ""),
            addr: String(row.dutyAddr ?? ""),
            tel: String(row.dutyTel1 ?? ""),
            lat: Number(row.wgs84Lat),
            lon: Number(row.wgs84Lon),
            hours,
            category: clinic ? String(row.dutyDivNam ?? "") : undefined,
          };
        });
      })()
    : xmlItems(text).map((block) => ({
        id: xmlField(block, "hpid"),
        name: xmlField(block, "dutyName"),
        addr: xmlField(block, "dutyAddr"),
        tel: xmlField(block, "dutyTel1"),
        lat: Number(xmlField(block, "wgs84Lat")),
        lon: Number(xmlField(block, "wgs84Lon")),
        hours: hoursFromDuty(block),
        category: clinic ? xmlField(block, "dutyDivNam") : undefined,
      }));
  return blocks.filter((item) => item.name && item.addr.includes("오산시") && Number.isFinite(item.lat) && Number.isFinite(item.lon));
}

async function fetchPlacePages(base: string, apiKey: string, clinic: boolean) {
  const items: Place[] = [];
  let page = 1;
  let total = Infinity;
  while ((page - 1) * 500 < total && page <= 4) {
    const url = dataProxyBase()
      ? proxyUrl(clinic ? "/nmc/clinic" : "/nmc/pharmacy", {
          pageNo: String(page),
          numOfRows: "500",
        })
      : apiKey
        ? dataGoKrUrl(base, apiKey, {
            Q0: "경기도",
            Q1: "오산시",
            pageNo: String(page),
            numOfRows: "500",
          })
        : "";
    if (!url) throw new Error("proxy");
    const response = await fetchGatewayText(url, 15000);
    const text = response.text;
    const code = gatewayCode(text);
    if (code && code !== "00" && code !== "0") throw new Error(code);
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const parsed = parseItems(text, clinic);
    items.push(...parsed);
    const totalMatch = text.match(/<totalCount>\s*(\d+)\s*<\/totalCount>/) || text.match(/"totalCount"\s*:\s*(\d+)/);
    total = totalMatch ? Number(totalMatch[1]) : parsed.length;
    if (!parsed.length) break;
    page += 1;
  }
  if (!items.length) throw new Error("empty");
  return items;
}

async function refreshPlaces() {
  const apiKey = keyOf();
  if (!canRefreshPlaces()) return;
  const bundledPharmacies = pharmacies ?? (await readPlaces("pharmacies.json"));
  const bundledClinics = clinics ?? (await readPlaces("clinics.json"));
  try {
    const items = await fetchPlacePages(
      "https://apis.data.go.kr/B552657/ErmctInsttInfoInqireService/getParmacyListInfoInqire",
      apiKey,
      false,
    );
    pharmacies = { ...bundledPharmacies, collected_at: new Date().toISOString(), items };
  } catch (error) {
    sanitizeError(error, apiKey);
    pharmacies = bundledPharmacies;
  }
  try {
    const items = await fetchPlacePages(
      "https://apis.data.go.kr/B552657/HsptlAsembySearchService/getHsptlMdcncListInfoInqire",
      apiKey,
      true,
    );
    clinics = { ...bundledClinics, collected_at: new Date().toISOString(), items };
  } catch (error) {
    sanitizeError(error, apiKey);
    clinics = bundledClinics;
  }
  refreshedAt = Date.now();
}

async function ensurePlaces() {
  if (!pharmacies) pharmacies = await readPlaces("pharmacies.json");
  if (!clinics) clinics = await readPlaces("clinics.json");
  if (canRefreshPlaces() && Date.now() - refreshedAt >= DAY_MS && !refreshJob) {
    refreshJob = refreshPlaces().finally(() => {
      refreshJob = null;
    });
  }
}

function decorate(place: Place, now: Date, kind: "pharmacy" | "clinic", collected: string) {
  const hours = medicalHours(place.hours);
  const state = openState(hours, now);
  return {
    id: place.id,
    source: kind === "pharmacy" ? "국립중앙의료원 약국" : "국립중앙의료원 병·의원",
    checked_at: collected,
    hours, activity: activity(state,kind),
    kind,
    name: place.name,
    addr: place.addr,
    tel: place.tel,
    lat: place.lat,
    lon: place.lon,
    category: place.category ?? (kind === "pharmacy" ? "약국" : "병의원"),
    open: state.open,
    closing_soon: state.closingSoon,
    closes_at: state.closesAt,
  };
}

export async function getOpenPlaces() {
  await ensurePlaces();
  const now = new Date();
  const events = JSON.parse(await readFile(path.join(DATA, "events.json"), "utf8")) as {
    verified_services: { libraries: Library[] };
  };
  const { places } = await loadNeighborhood();
  const restaurants = schedules.flatMap(schedule => {
    const item = places.find(place => place.id === schedule.id);
    if (item?.lat == null || item.lon == null) return [];
    const state = openState(schedule.hours, now, schedule.breaks);
    return [{
      id: item.id, kind: "restaurant", category: "음식점", name: item.title,
      addr: item.address, tel: item.phone, lat: item.lat, lon: item.lon,
      checked_at: schedule.checked_at,
      activity: activity(state,"shop"), hours:schedule.hours, breaks:schedule.breaks,
      open: state.open, closing_soon: state.closingSoon, closes_at: state.closesAt,
    }];
  });
  // A refresh may succeed for only one directory. Keep the collection
  // timestamp with its own rows, independently of response generation.
  const directory = (file: PlaceFile | null, kind: "pharmacy" | "clinic") =>
    file ? file.items.map(item => decorate(item, now, kind, file.collected_at)) : [];
  const pharmacyRows = directory(pharmacies, "pharmacy");
  const clinicRows = directory(clinics, "clinic");
  const libraryRows = events.verified_services.libraries
    .filter((item) => item.lat != null && item.lon != null)
    .map((item) => {
      const branch = branches.find(b => b.name === item.name);
      const hours = libraryHours(item.hours, now, item.name);
      const state = openState(hours, now);
      return {
        id: item.name,
        hours, activity: activity(state,"library"),
        kind: "library" as const,
        name: item.name,
        addr: item.address ?? "",
        tel: branch?.phone ?? "",
        source: "오산시 도서관 자료실 운영시간",
        checked_at: branch?.checkedAt ?? "",
        lat: item.lat as number,
        lon: item.lon as number,
        category: "도서관",
        open: state.open,
        closing_soon: state.closingSoon,
        closes_at: state.closesAt,
      };
    });
  return {
    generated_at: new Date().toISOString(),
    restaurants: restaurants.filter((item) => item.open),
    others: [...restaurants, ...pharmacyRows, ...clinicRows, ...libraryRows].filter(item => !item.open),
    pharmacies: pharmacyRows.filter((item) => item.open),
    clinics: clinicRows.filter((item) => item.open),
    libraries: libraryRows.filter((item) => item.open),
  };
}
