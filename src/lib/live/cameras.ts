import { createHash } from "node:crypto";
import { get } from "node:https";
import districts from "../../../data/dong_stats.json";
import { pointInRing } from "../map/project";
import { cached } from "./cache";
import { itsKey } from "./keys";
import { busProxyBase, providerFetch } from "./proxy";

const provider = "국가교통정보센터";
const areas = districts.features.flatMap(({ geometry }) =>
  geometry.coordinates.map(polygon => polygon.map(ring => ring.map(([x, z]) => ({ x, z }))))
);
const bounds = { minX: "126.9951", maxX: "127.1037", minY: "37.1253", maxY: "37.2005" };

export type Camera = { id: string; name: string; lat: number; lon: number; provider: string };
type Playback = { url: string; format?: "hls" | "mp4" };
type Entry = { camera: Camera } & Playback;
type Row = Record<string, unknown>;

function insideOsan(lon: number, lat: number) {
  return areas.some(([outer, ...holes]) =>
    pointInRing(lon, lat, outer) && !holes.some(hole => pointInRing(lon, lat, hole)));
}

// Only pass through public HTTPS media URLs explicitly returned by the official service.
// Never rewrite HTTP, follow a redirect, forward a signed query or fetch the stream here.
const domains = ["its.go.kr", "ex.co.kr", "roadplus.co.kr", "gits.gg.go.kr", "ktict.co.kr"];
const sensitive = /(?:0(?:1[016789]|2|[3-6]\d)[- .]?\d{3,4}[- .]?\d{4}|[0-9]{6}-?[1-8]\d{6}|@|token|signature|apikey|password|secret)/i;

// The HTTPS directory also returns opaque paths without a file extension.
// Never infer a format from the port or attempt to reconstruct the path.
const opaqueKtict = /^https:\/\/cctvsec\.ktict\.co\.kr(?::8082)?\/\d{1,12}\/[A-Za-z0-9+/_-]{40,490}={0,2}$/;
function directoryFormat(row: Row): Playback["format"] {
  const formats = new Set<Playback["format"]>();
  for (const type of [row.cctvType, row.cctvtype]) {
    if (type == null || type === "") continue;
    if (type === "4" || type === 4) formats.add("hls");
    else if (type === "5" || type === 5) formats.add("mp4");
    else return;
  }
  for (const value of [row.cctvFormat, row.cctvformat]) {
    if (value == null || value === "") continue;
    if (typeof value !== "string") return;
    const format = value.toLowerCase();
    if (format !== "hls" && format !== "mp4") return;
    formats.add(format);
  }
  return formats.size === 1 ? formats.values().next().value : undefined;
}

function playback(row: Row, key: string): Playback | null {
  const raw: unknown = row.cctvUrl ?? row.cctvurl;
  if (typeof raw !== "string" || (key && raw.includes(key)) || sensitive.test(raw)) return null;
  if (raw.length > 512) return null;
  if (opaqueKtict.test(raw) && URL.parse(raw)?.href === raw) {
    const format = directoryFormat(row);
    return format ? {url: raw, format} : null;
  }
  if (!/^https:\/\/[a-z0-9.-]+(?::8082)?\/[\w./-]+\.(?:m3u8|mp4)$/i.test(raw)) return null;
  const parsed = URL.parse(raw);
  if (!parsed || parsed.href !== raw || !domains.some(d => parsed.hostname === d || parsed.hostname.endsWith("." + d))) return null;
  if (parsed.port && !(parsed.hostname === "cctvsec.ktict.co.kr" && parsed.port === "8082")) return null;
  return {url: raw};
}

function entries(payload: unknown, key: string): Entry[] {
  if (!payload || typeof payload !== "object") return [];
  const root = payload as Row;
  const response = (root.response ?? root.cctvresponse ?? root) as Row;
  const header = (response.header ?? root.header) as Row | undefined;
  if (header?.resultCode != null && !/^(?:0+|200|SUCCESS)$/.test(String(header.resultCode))) return [];
  const body = (response.body ?? response) as Row;
  const source = body.items ?? body.data;
  const raw = Array.isArray(source) ? source : (source as Row | undefined)?.item ?? source;
  const rows = Array.isArray(raw) ? raw : [raw];
  const result: Entry[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const title = row.cctvName ?? row.cctvname;
    if (typeof title !== "string") continue;
    const name = title.trim();
    if (!name || name.length > 90 || !/^[가-힣a-z0-9 ._()[\]·~/-]+$/i.test(name) || (key && name.includes(key)) || sensitive.test(name)) continue;
    const lon = Number(row.coordX ?? row.coordx), lat = Number(row.coordY ?? row.coordy);
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || !insideOsan(lon, lat)) continue;
    const media = playback(row, key);
    if (!media) continue;
    const id = createHash("sha256").update(JSON.stringify([name, lat, lon])).digest("hex").slice(0, 24);
    result.push({ camera: { id, name, lat, lon, provider }, ...media });
  }
  return result;
}

// There is no direction selector for identical labels. Collapse repeated
// rows, but withhold every ambiguous mapping instead of picking the last
// road class that returned a URL. Distinct directions can share a pole.
function uniqueCameras(groups: Entry[][]) {
  const unique = new Map<string, Entry>();
  const names = new Set<string>();
  const urls = new Set<string>();
  const conflicts = new Set<string>();
  const label = (entry: Entry) => entry.camera.name.replace(/\s+/g, "").toLowerCase();
  for (const entry of groups.flat()) {
    const identity = JSON.stringify([entry.camera.id, entry.url, entry.format]);
    if (unique.has(identity)) continue;
    unique.set(identity, entry);
    const name = label(entry);
    if (names.has(name)) conflicts.add(name);
    if (urls.has(entry.url)) conflicts.add(entry.url);
    names.add(name);
    urls.add(entry.url);
  }
  return [...unique.values()].filter(entry => !conflicts.has(label(entry)) && !conflicts.has(entry.url));
}

// https://www.data.go.kr/data/15040466/openapi.do
// Use the gateway directly so no framework fetch cache or diagnostics record its query.
function requestIts(type: "ex" | "its", key: string): Promise<unknown> {
  const endpoint = new URL("https://openapi.its.go.kr:9443/cctvInfo");
  endpoint.search = new URLSearchParams({ apiKey: key, type, cctvType: "4", ...bounds, getType: "json" }).toString();
  return new Promise(resolve => {
    const request = get(endpoint, { signal: AbortSignal.timeout(6000) }, res => {
      if (res.statusCode !== 200) {
        res.destroy();
        resolve(null);
        return;
      }
      let text = "";
      res.setEncoding("utf8");
      res.on("data", chunk => {
        text += chunk;
        if (text.length > 1_000_000) {
          res.destroy();
          resolve(null);
        }
      });
      res.on("end", () => {
        try { resolve(JSON.parse(text)); } catch { resolve(null); }
      });
      res.on("error", () => resolve(null));
    });
    request.on("error", () => resolve(null));
  });
}

// The production relay owns the credentials and the global request budget.
// It receives neither a selected camera ID nor a visitor's home or position.
async function requestDirectory(base: string): Promise<unknown> {
  const response = await providerFetch(base + "/its/cameras", {
    signal: AbortSignal.timeout(13_000), redirect: "error", cache: "no-store",
    headers: { Accept: "application/json" },
  });
  if (!response.ok || Number(response.headers.get("content-length")) > 1_000_000) return null;
  const text = await response.text();
  return text.length <= 1_000_000 ? JSON.parse(text) : null;
}

const cameraKey = () => process.env.VERCEL === "1" || ["production","preview"].includes(process.env.VERCEL_ENV ?? "") ? "" : process.env.ITS_CCTV_API_KEY?.trim() || itsKey();

export function cameraService(read = requestIts, credential = cameraKey, relay = requestDirectory) {
  // Two road classes per refresh, at most 744 calls per continuously running instance in 31 days.
  async function load(host: string) {
    const base = host && busProxyBase(host);
    if (base) {
      return cached("its-camera-relay:" + base, 60_000, async () => {
        const data = await relay(base);
        return uniqueCameras([entries(data, "")]);
      });
    }
    const key = credential();
    if (!key) return [];
    const scope = createHash("sha256").update(key).digest("hex");
    return cached("its-public-cameras:" + scope, 2 * 60 * 60_000, async () => {
      // ITS rejects overlapping requests for a single key (4005).
      const groups: Entry[][] = [];
      for (const type of ["ex", "its"] as const) {
        try { groups.push(entries(await read(type, key), key)); } catch { /* independent road classes */ }
      }
      return uniqueCameras(groups);
    });
  }
  return async (id: string | null, host = "") => {
    if (id !== null && !/^[a-f0-9]{24}$/.test(id)) return { available: false, url: null };
    const list = await load(host).catch(() => []);
    if (id !== null) {
      const media = list.find(entry => entry.camera.id === id);
      if (!media) return { available: false, url: null };
      return { available: true, url: media.url, ...(media.format ? {format: media.format} : {}) };
    }
    return { available: list.length > 0, items: list.map(entry => entry.camera) };
  };
}

export const getCameras = cameraService();
