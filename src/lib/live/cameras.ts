import { createHash } from "node:crypto";
import { get } from "node:https";
import districts from "../../../data/dong_stats.json";
import { pointInRing } from "../map/project";
import { cached } from "./cache";
import { itsKey } from "./keys";

const provider = "국가교통정보센터";
const areas = districts.features.flatMap(({ geometry }) =>
  geometry.coordinates.map(polygon => polygon.map(ring => ring.map(([x, z]) => ({ x, z }))))
);
const bounds = { minX: "126.9951", maxX: "127.1037", minY: "37.1253", maxY: "37.2005" };

export type Camera = { id: string; name: string; lat: number; lon: number; provider: string };
type Entry = { camera: Camera; url: string };
type Row = Record<string, unknown>;

function insideOsan(lon: number, lat: number) {
  return areas.some(([outer, ...holes]) =>
    pointInRing(lon, lat, outer) && !holes.some(hole => pointInRing(lon, lat, hole)));
}

// Only pass through public HTTPS media URLs explicitly returned by the official service.
// Never rewrite HTTP, follow a redirect, forward a signed query or fetch the stream here.
const domains = ["its.go.kr", "ex.co.kr", "roadplus.co.kr", "gits.gg.go.kr"];
const sensitive = /(?:0(?:1[016789]|2|[3-6]\d)[- .]?\d{3,4}[- .]?\d{4}|[0-9]{6}-?[1-8]\d{6}|@|token|signature|apikey|password|secret)/i;

function playback(raw: unknown, key: string) {
  if (typeof raw !== "string" || raw.length > 512 || raw.includes(key) || sensitive.test(raw)) return null;
  if (!/^https:\/\/[a-z0-9.-]+\/[\w./-]+\.(?:m3u8|mp4)$/i.test(raw)) return null;
  const parsed = URL.parse(raw);
  if (!parsed || parsed.href !== raw || !domains.some(d => parsed.hostname === d || parsed.hostname.endsWith("." + d))) return null;
  return raw;
}

function entries(payload: unknown, key: string): Entry[] {
  if (!payload || typeof payload !== "object") return [];
  const root = payload as Row;
  const response = (root.response ?? root) as Row;
  const header = response.header as Row | undefined;
  if (header?.resultCode != null && !/^0+$/.test(String(header.resultCode))) return [];
  const body = response.body as Row | undefined;
  const source = body?.items;
  const raw = Array.isArray(source) ? source : (source as Row | undefined)?.item;
  const rows = Array.isArray(raw) ? raw : [raw];
  const result: Entry[] = [];
  for (const row of rows) {
    if (!row || typeof row !== "object" || typeof row.cctvName !== "string") continue;
    const name = row.cctvName.trim();
    if (!name || name.length > 90 || !/^[가-힣a-z0-9 ._()[\]·~/-]+$/i.test(name) || name.includes(key) || sensitive.test(name)) continue;
    const lon = Number(row.coordX), lat = Number(row.coordY);
    if (!Number.isFinite(lon) || !Number.isFinite(lat) || !insideOsan(lon, lat)) continue;
    const url = playback(row.cctvUrl, key);
    if (!url) continue;
    const id = createHash("sha256").update(JSON.stringify([name, lat, lon])).digest("hex").slice(0, 24);
    result.push({ camera: { id, name, lat, lon, provider }, url });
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
    const identity = JSON.stringify([entry.camera.id, entry.url]);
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
  endpoint.search = new URLSearchParams({ apiKey: key, type, cctvType: "1", ...bounds, getType: "json" }).toString();
  return new Promise(resolve => {
    const request = get(endpoint, { signal: AbortSignal.timeout(8000) }, res => {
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

export function cameraService(read = requestIts, credential = itsKey) {
  // Two road classes per refresh, at most 744 calls per continuously running instance in 31 days.
  async function load() {
    const key = credential();
    if (!key) return [];
    const scope = createHash("sha256").update(key).digest("hex");
    return cached("its-public-cameras:" + scope, 2 * 60 * 60_000, async () => {
      const groups = await Promise.all((["ex", "its"] as const).map(async type => {
        try { return entries(await read(type, key), key); } catch { return []; }
      }));
      return uniqueCameras(groups);
    });
  }
  return async (id: string | null) => {
    if (id !== null && !/^[a-f0-9]{24}$/.test(id)) return { available: false, url: null };
    const list = await load().catch(() => []);
    if (id !== null) {
      const url = list.find(entry => entry.camera.id === id)?.url ?? null;
      return { available: !!url, url };
    }
    return { available: list.length > 0, items: list.map(entry => entry.camera) };
  };
}

export const getCameras = cameraService();
