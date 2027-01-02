// Node-only directory. Resolve public codes against shipped records; never read a
// request, a household, pins or a live provider when generating a shared page.
import { readFile } from "node:fs/promises";
import path from "node:path";
import { publicPhone, shareCode, type SharedPlace } from "@/lib/share";
import { readMedical } from "./live/medical-snapshot";
import { medicalPoint } from "./live/medical-location";
import { readDataJson, type EventsFile } from "./data";
import { loadBoardingStops } from "./boarding-stops";
import boarding from "./live/boarding-index.json";
import { stopDirection, type Stop } from "./stop-directory";
import { seoulDay } from "./service-day";
import { activity, libraryHours, medicalHours, openState, type HoursMap } from "./live/hours";
import { sites } from "./map/sites";
import { isWorkSite, workAt } from "./map/works";
import { civicPlaces } from "./map/civic-places";
import { municipalEntries } from "./map/municipal";
import { buildings, facilities, streetHint } from "@/app/market/osaek/guide";
import { archivedPlace, rentalId } from "./share-eligibility";
import { rentalPlaces } from "./osan-rentals";
import { nearbyShops } from "./nearby-shops";
import { shopListing } from "./home-range";
import { isLocalShop } from "./public-exposure";
import { placeProfile, roadAddress } from "./place-format";
import { publicHref } from "./incoming";
import stores from "../../data/places.json";
import schedules from "./live/restaurant-hours.json";

type Place = NonNullable<SharedPlace["place"]>;
type Entry = () => SharedPlace | undefined;
type Medical = {
  collected_at: string;
  items: { id: string; name: string; addr: string; tel?: string; lat: number; lon: number; hours: HoursMap }[];
};

function shared(place: Place, at: Date): SharedPlace {
  const { kind, id, name, addr: address, hours, breaks } = place;
  const phone = publicPhone(place.tel);
  if (hours) {
    const state = openState(hours, at, breaks);
    place = { ...place, open: state.open, closing_soon: state.closingSoon,
      closes_at: state.closesAt, activity: activity(state, kind) };
  }
  return { kind, id, name, address, phone, place: { ...place, dist_m: null, tel: phone } };
}

const noStatus = { dist_m: null, open: null, closing_soon: false, closes_at: null };

async function medicalFile(file: "clinics.json" | "pharmacies.json"): Promise<Medical> {
  return JSON.parse(await readFile(path.join(process.cwd(), "data", file), "utf8"));
}

function publicIndex() {
  const entries = new Map<string, Entry | undefined>();
  function add(kind: string, id: string, entry: Entry) {
    const key = shareCode(kind, id);
    // Keep a tombstone even if a third record has the same public code.
    entries.set(key, entries.has(key) ? undefined : entry);
  }

  return { entries, add };
}

// Small fixed directories remain available even when a medical or bus file
// cannot be opened. No file reads or provider calls are needed for these.
function fixedDirectory() {
  const { entries, add } = publicIndex();
  for (const site of rentalPlaces) {
    const id = rentalId(site);
    add("rental", id, () => ({ kind: "rental", id, name: site.name, address: site.address,
      description: site.preview }));
  }
  for (const { id, name, address, access, phone } of facilities) {
    add("visit", id, () => ({ kind: "visit", id, name, address, description: "오산오색시장 · " + access,
      phone: publicPhone(phone) }));
  }
  return entries;
}

async function buildDirectory() {
  const { entries, add } = publicIndex();
  const [directory, events, clinics, pharmacies] = await Promise.all([
    loadBoardingStops(), readDataJson<EventsFile>("events.json"),
    medicalFile("clinics.json"), medicalFile("pharmacies.json"),
  ]);

  for (const site of sites) {
    const { id, name, address } = site;
    add("site", id, () => {
      const work = isWorkSite(site) && workAt(name, seoulDay(new Date()).date);
      if (isWorkSite(site) && !work) return;
      return { kind: "site", id, name, address, phone: publicPhone(site.phone),
        description: work ? work.label + " · " + work.work.when : site.category };
    });
  }
  for (const [type, campus, address] of civicPlaces) {
    const kind = type === "school" ? "school" : "office";
    for (const name of campus.split(" · ")) {
      const office = kind === "office" ? municipalEntries(name).main : undefined;
      add(kind, name, () => ({ kind, id: name, name, address,
        phone: publicPhone(office?.phone), description: office?.phoneLabel }));
    }
  }
  function addStop(stop: Stop) {
    const id = stop.station_id;
    const address = [stop.station_no && "정류장 " + stop.station_no, stopDirection(stop)]
      .filter(Boolean).join(" · ") || "오산시 버스 정류장";
    add("stop", id, () => ({ kind: "stop", id, name: stop.name, address }));
  }
  for (const row of directory.stops) addStop(row);
  if (directory.collected_at === boarding.collected_at) {
    for (const row of boarding.other_stops) {
      if (row.boarding === "terminal" || row.boarding === "listed") addStop({ ...row, boarding: row.boarding });
    }
  }
  for (const [kind, file] of [["clinic", clinics], ["pharmacy", pharmacies]] as const) {
    for (const record of file.items) {
      const {id,name,addr,tel,lat,lon,hours}=medicalPoint(record);
      if (!id || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
      add(kind, id, () => shared({
        ...noStatus, id, name, kind, addr, tel, lat, lon, hours: medicalHours(hours),
        checked_at: file.collected_at, source: kind === "clinic" ? "국립중앙의료원 병·의원" : "국립중앙의료원 약국",
      }, new Date()));
    }
  }
  for (const library of events.verified_services.libraries) {
    const { name, lat, lon } = library;
    if (lat == null || lon == null) continue;
    const branch = municipalEntries(name).main;
    add("library", name, () => {
      const now = new Date();
      return shared({
        ...noStatus, id: name, name, kind: "library", lat, lon, addr: library.address ?? "",
        tel: branch?.phone, hours: libraryHours(library.hours, now, name),
        source: "오산시 도서관 자료실 운영시간", checked_at: branch?.checkedAt ?? "",
      }, now);
    });
  }

  // Only use the places directory, without running neighborhood ranking or loading a home.
  for (const row of stores.items) {
    if (!isLocalShop({ title: row.name, category: row.category })) continue;
    const schedule = schedules.find(item => item.id === row.id);
    add("shop", row.id, () => shared({
      ...noStatus, kind: "shop", id: row.id, name: row.name, addr: roadAddress(row.address), tel: row.phone ?? undefined,
      lat: row.lat, lon: row.lon, profile: placeProfile(row), traits: [row.category, ...(row.official_designations ?? [])],
      source: row.source, url: publicHref(row.url), child_ok: row.kid_friendly, hours_text: row.hours,
      hours: schedule?.hours, breaks: schedule?.breaks, checked_at: schedule?.checked_at ?? row.checked_at,
    }, new Date()));
  }
  for (const row of nearbyShops) {
    add("shop", row.id, () => {
      const at = new Date();
      return shared(shopListing(row, 0, at), at);
    });
  }
  for (const building of buildings) {
    for (const shop of building.shops) {
      const id = building.id + "/" + shop.name;
      add("market", id, () => ({
        kind: "market", id, name: shop.name, description: "오산오색시장 · " + streetHint(building),
        address: "경기도 오산시 " + [building.address, shop.unit].filter(Boolean).join(" "),
      }));
    }
  }
  return entries;
}

// Cache only fixed public records and their lookup functions. Materialize the
// current opening status on each call, and never hand a caller shared nested data.
let fixed: ReturnType<typeof fixedDirectory> | undefined;
let pending: ReturnType<typeof buildDirectory> | undefined;
export async function resolveSharedPlace(code: string): Promise<SharedPlace | undefined> {
  if (!code || code.length > 32) return;
  if (code.startsWith("rental-") || code.startsWith("visit-")) {
    fixed ??= fixedDirectory();
    return fixed.get(code)?.();
  }
  // Only load a large reviewed archive when its own code is requested.
  if (code.startsWith("pay-")) {
    const archive = (await import("./live/osaek-reviewed.json")).default;
    return archivedPlace("pay", archive, code);
  }
  if (code.startsWith("academy-")) {
    const archive = (await import("./live/academy-directory.json")).default;
    return archivedPlace("academy", archive as {asOf:string; items:import("./academies").Academy[]}, code);
  }
  pending ??= buildDirectory().catch(error => {
    pending = undefined;
    throw error;
  });
  const entry = (await pending).get(code);
  const item=entry?.();
  if (!item) return;
  if ((item.kind==="clinic" || item.kind==="pharmacy") && item.place) {
    // Links stay anchored to reviewed names and addresses. A verified
    // withdrawal or a move invalidates the old link, even across releases.
    const file=(await readMedical(1500))[item.kind];
    if (file && Date.parse(file.collected_at)>Date.parse(item.place?.checked_at ?? "")) {
      const row=file.items.find(row=>row.id===item.id);
      if (!row || row.name!==item.name || row.addr!==item.address) return;
      const {lat,lon}=medicalPoint(row);
      return shared({...noStatus,kind:item.kind,id:item.id,name:row.name,addr:row.addr,tel:row.tel,
        lat,lon,hours:medicalHours(row.hours),checked_at:file.collected_at,source:item.place.source},new Date());
    }
  }
  return structuredClone(item);
}
