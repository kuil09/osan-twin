import schedules from "./restaurant-hours.json";
import { loadNeighborhood } from "@/lib/local-data";
import { readShipped } from "@/lib/incoming";
import { fetchGatewayText, sanitizeError } from "@/lib/live/sanitize";
import { dataGoKrKey } from "@/lib/live/keys";
import { busProxyBase } from "@/lib/live/proxy";
import { dataGoKrUrl, gatewayCode } from "@/lib/live/service-key";
import { libraryHours, medicalHours, openState, activity, type HoursMap } from "@/lib/live/hours";
import { medicalPoint } from "./medical-location";
import { cleanMedical, MEDICAL_TTL, newerMedical, publishMedical, readMedical, type MedicalRow } from "./medical-snapshot";
import branches from "../map/municipal-libraries.json";

const DAY_MS = 24 * 60 * 60 * 1000;

type Place = MedicalRow;

type PlaceFile = {
  collected_at: string;
  open_now_spec: { holidays: string[] };
  items: Place[];
  publicIndex: Map<string,Place>;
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
const retry = () => ({due:0, failures:0});
const clinicRefresh = retry();
const pharmacyRefresh = retry();
let refreshJob: Promise<void> | null = null;

async function readPlaces(file: "pharmacies.json" | "clinics.json") {
  const source=await readShipped<Omit<PlaceFile,"publicIndex">>(file);
  // Shared links resolve against the shipped catalog, not today's relay cache.
  return {...source,publicIndex:new Map(source.items.map(p=>[p.id,p]))};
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

async function fetchPlacePages(base: string, apiKey: string, clinic: boolean, relay: string) {
  const items: Place[] = [];
  let page = 1;
  let total = Infinity;
  // A cache miss can finish after midnight. Use the earliest provider
  // page timestamp, even if it is newer than the request start time.
  let collectedAt = relay ? Infinity : Date.now();
  const ids = new Set<string>();
  while ((page - 1) * 500 < total && page <= 4) {
    const url = relay
      ? `${relay}/nmc/${clinic ? "clinic" : "pharmacy"}?pageNo=${page}&numOfRows=500`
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
    if (relay) {
      // Collection time belongs to the source page, even when the city
      // directory was served from a shared edge or Durable Object cache.
      const fetched = Date.parse(response.headers.get("X-Fetched-At") ?? "");
      if (!Number.isFinite(fetched) || fetched > Date.now() + 60_000 || Date.now() - fetched > DAY_MS) {
        throw new Error("invalid source date");
      }
      collectedAt = Math.min(collectedAt, fetched);
    }
    const parsed = parseItems(text, clinic);
    const totalMatch = text.match(/<totalCount>\s*(\d+)\s*<\/totalCount>/) || text.match(/"totalCount"\s*:\s*"?(\d+)/);
    const reported = totalMatch ? Number(totalMatch[1]) : NaN;
    const returnedPage = text.match(/<pageNo>\s*(\d+)\s*<\/pageNo>/) || text.match(/"pageNo"\s*:\s*"?(\d+)/);
    if ((returnedPage && Number(returnedPage[1])!==page) || !Number.isSafeInteger(reported) || reported <= 0 || reported > 2000 ||
        (page > 1 && reported !== total) || parsed.length !== Math.min(500, reported - items.length)) {
      throw new Error("partial directory");
    }
    for (const place of parsed) {
      if (!place.id || ids.has(place.id) || !place.lat || !place.lon) throw new Error("invalid place");
      ids.add(place.id);
    }
    items.push(...parsed);
    total = reported;
    page += 1;
  }
  if (items.length !== total) throw new Error("incomplete directory");
  return cleanMedical({items,collected_at:new Date(collectedAt).toISOString()});
}

async function refreshPlaces(relay: string, apiKey: string) {
  if (!clinics || !pharmacies) return;
  const saved=relay ? await readMedical(1200) : {};
  async function directory(clinic:boolean, file:PlaceFile) {
    const kind = clinic ? "clinic" : "pharmacy";
    const state = clinic ? clinicRefresh : pharmacyRefresh;
    const install = (next:PlaceFile) => {
      if (clinic) clinics=next;
      else pharmacies=next;
    };
    const previous=newerMedical(kind,file,saved);
    if (previous!==file) install({...file,...previous});
    const at=Date.parse(previous.collected_at);
    if (relay && saved[kind]===previous && at+MEDICAL_TTL>Date.now()) {
      state.due=at+MEDICAL_TTL;
      state.failures=0;
      return;
    }
    if (Date.now() < state.due) return;
    try {
      const fresh = await fetchPlacePages(
        clinic ? "https://apis.data.go.kr/B552657/HsptlAsembySearchService/getHsptlMdcncListInfoInqire"
          : "https://apis.data.go.kr/B552657/ErmctInsttInfoInqireService/getParmacyListInfoInqire",
        apiKey, clinic, relay,
      );
      const fetched=Date.parse(fresh.collected_at);
      if (fetched < at || (relay && fetched+MEDICAL_TTL<=Date.now())) throw new Error("older directory");
      install({...file,...fresh});
      state.failures = 0;
      state.due = fetched + (relay ? MEDICAL_TTL : DAY_MS);
      // Failure to save a valid list must neither discard it in this
      // instance nor trigger another paid call to the original provider.
      if (relay) await publishMedical(kind,fresh).catch(()=>{});
    } catch (error) {
      state.due = Date.now() + Math.min(6*3600_000, 900_000 * 2 ** Math.min(state.failures++,5));
      sanitizeError(error, apiKey);
    }
  }
  await Promise.all([directory(false, pharmacies), directory(true, clinics)]);
}

type Schedule = (job: () => Promise<void>) => void;
async function ensurePlaces(host:string, schedule:Schedule) {
  if (!pharmacies || !clinics) {
    const [p,c]=await Promise.all([readPlaces("pharmacies.json"),readPlaces("clinics.json")]);
    pharmacies ??= p;
    clinics ??= c;
  }
  const relay = busProxyBase(host);
  const apiKey = relay ? "" : dataGoKrKey();
  if (!relay && !apiKey) return;
  if (!refreshJob && Date.now()>=Math.min(clinicRefresh.due,pharmacyRefresh.due)) {
    const job=refreshPlaces(relay,apiKey).finally(()=>{refreshJob=null;});
    refreshJob=job;
    schedule(()=>job);
  }
  // A hot city cache is normally faster than an extra browser round trip.
  // Never keep the map waiting for a slow gateway, or reset its 12h clock.
  if (relay && refreshJob) {
    let timer:ReturnType<typeof setTimeout>|undefined;
    try {
      await Promise.race([refreshJob,new Promise<void>(resolve=>{timer=setTimeout(resolve,450);})]);
    } finally {clearTimeout(timer);}
  }
}

// The existing daily job shares the same store and relay limits.
export async function checkMedicalLists() {
  if (process.env.VERCEL_ENV!=="production" || process.env.VERCEL!=="1" ||
      !process.env.DATABASE_URL?.trim()) return false;
  await ensurePlaces("osan-twin.vercel.app",()=>{});
  await refreshJob;
  const {clinic,pharmacy}=await readMedical(2000);
  return [clinic,pharmacy].every(file=>!!file && Date.parse(file.collected_at)+MEDICAL_TTL>Date.now());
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

export async function getOpenPlaces(host = "", schedule: Schedule = job => { void job(); }) {
  await ensurePlaces(host, schedule);
  const now = new Date();
  const events = await readShipped<{ verified_services: { libraries: Library[] } }>("events.json");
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
    file ? file.items.map(item => {
      const row=decorate(medicalPoint(item), now, kind, file.collected_at);
      const known=file.publicIndex.get(item.id);
      return known && known.name===item.name && known.addr===item.addr
        ? row : {...row,shareable:false as const};
    }) : [];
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
    generated_at: now.toISOString(),
    validUntil: Math.min(
      +now + (refreshJob ? 60_000 : 900_000),
      ...[clinicRefresh.due,pharmacyRefresh.due].filter(due=>due>+now),
    ),
    restaurants: restaurants.filter((item) => item.open),
    others: [...restaurants, ...pharmacyRows, ...clinicRows, ...libraryRows].filter(item => !item.open),
    pharmacies: pharmacyRows.filter((item) => item.open),
    clinics: clinicRows.filter((item) => item.open),
    libraries: libraryRows.filter((item) => item.open),
  };
}
