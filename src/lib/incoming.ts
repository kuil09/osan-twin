import { readFile } from "node:fs/promises";
import path from "node:path";
import { safeHttpUrl } from "@/lib/format";

const DATA = path.join(process.cwd(), "data");

export const INCOMING_FILES = [
  "pilot.json",
  "local_events.json",
  "osan_life.json",
  "places.json",
  "changes.json",
  "cleanup.json",
  "sources.json",
] as const;

export type IncomingFile = (typeof INCOMING_FILES)[number];

// These fixed, shipped JSON inputs do not change within one deployment.
// Do not store coordinates, derived results or remote observations here.
type ShippedFile = IncomingFile | "pharmacies.json" | "clinics.json" | "events.json";
const inputs = new Map<ShippedFile, Promise<unknown>>();

function freezeInput(value:unknown):unknown {
  if (value && typeof value==="object") {
    for (const child of Object.values(value)) freezeInput(child);
    Object.freeze(value);
  }
  return value;
}

export function readShipped<T>(file:ShippedFile):Promise<T> {
  const hit = inputs.get(file);
  if (hit) return hit as Promise<T>;
  const pending = readFile(path.join(DATA,file),"utf8")
    .then(text => freezeInput(JSON.parse(text)) as T)
    .catch(error => { inputs.delete(file); throw error; });
  if (process.env.NODE_ENV !== "development") inputs.set(file,pending);
  return pending;
}

export async function readIncoming<T>(file: IncomingFile): Promise<T | null> {
  try {
    return await readShipped<T>(file);
  } catch {
    return null;
  }
}

export type PilotArea = {
  id?: string;
  name: string;
  dong?: string;
  dongs?: string[];
  lat: number;
  lon: number;
  radius_m?: number;
  center?: { lat: number; lon: number };
  default_home_point?: {
    name: string;
    lat: number;
    lon: number;
    dong?: string;
    reason?: string;
  };
  source?: string;
  checked_at?: string;
};

export type SourceItem = {
  reference_date?: string;
  id: string;
  name: string;
  url: string;
  category?: string;
  auto_refreshable?: boolean;
  needs_api_key?: boolean;
  method?: string;
  source?: string;
  checked_at?: string;
};

const BLOCKED_HOSTS = [
  "open.neis.go.kr",
  "file.localdata.go.kr",
  "rt.molit.go.kr",
];

export function seoulToday(at = new Date()) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Seoul",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

export function shiftSeoulDate(today: string, days: number) {
  const [year, month, day] = today.split("-").map(Number);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return shifted.toISOString().slice(0, 10);
}

export function publicHref(url: string | null | undefined, urlKind?: string | null) {
  if (!url) return null;
  if (urlKind === "api_query" || urlKind === "download_page") return null;
  const href = safeHttpUrl(url);
  if (!href) return null;
  try {
    const parsed = new URL(href);
    const host = parsed.hostname.replace(/^www\./, "");
    if (BLOCKED_HOSTS.includes(host)) return null;
    if (parsed.pathname.includes("/fileData.do")) return null;
    if (host === "data.go.kr" && /download|fileData|csv/i.test(`${parsed.pathname}${parsed.search}`)) return null;
  } catch {
    return null;
  }
  return href;
}

// Public catalog pages belong on Sources. The same URL should never be
// presented as a booking or application link on a resident's detail sheet.
export function sourceHref(url: string | null | undefined) {
  if (url && /^https:\/\/www\.data\.go\.kr\/data\/\d{6,9}\/fileData\.do$/.test(url)) return url;
  return publicHref(url);
}

export function scheduleCurrent(
  item: { start?: string | null; end?: string | null; deadline?: string | null },
  today = seoulToday(),
) {
  const end = item.end?.slice(0, 10) || null;
  const start = item.start?.slice(0, 10) || null;
  const deadline = item.deadline?.slice(0, 10) || null;
  if (end && end < today) return false;
  if (!end && start && start < today) return false;
  if (!start && !end && deadline && deadline < today) return false;
  return true;
}

export function recentBusiness(
  item: { date?: string | null; deadline?: string | null },
  today = seoulToday(),
) {
  const deadline = item.deadline?.slice(0, 10) || null;
  if (deadline && deadline < today) return false;
  const date = item.date?.slice(0, 10) || null;
  if (!deadline && date && date < shiftSeoulDate(today, -45)) return false;
  return true;
}

export function articleTime(published: string | null | undefined, collected: string | null | undefined) {
  if (!published) return null;
  if (collected && published === collected) return null;
  if (published.includes("T04:30")) return null;
  return published;
}
