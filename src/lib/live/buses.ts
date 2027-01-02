import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fetchGatewayText, sanitizeError } from "@/lib/live/sanitize";
import { currentPosition, POSITION_TTL } from "@/lib/live/bus-positions";
import { gbisKey } from "@/lib/live/keys";
import { busProxyBase } from "@/lib/live/proxy";
import { dataGoKrUrl, gatewayCode } from "@/lib/live/service-key";

const DATA = path.join(process.cwd(), "data");
const GBIS_URL = "https://apis.data.go.kr/6410000/buslocationservice/v2/getBusLocationListv2";

type Stop = { seq: number; gbis_station_id: string; name: string; lat: number; lon: number };
type Route = {
  id: string;
  route_no: string;
  is_village: boolean;
  gbis_route_id: string | null;
  tago_route_id: string | null;
  stops: Stop[];
};

export type LiveBus = {
  id: string;
  route_id: string;
  route_no: string;
  is_village: boolean;
  plate_no: string;
  lat: number;
  lon: number;
  station_name: string;
  next_stop: string;
  collected_at: string;
};

const CACHE_PATH = path.join("/tmp", "osan-twin-bus-cache.json");
const DEFAULT_ROUTE_IDS = ["GGB223000099", "GGB223000105", "GGB223000100", "GGB241363012", "GGB241489002"];
const VILLAGE_ROUTE_IDS = ["GGB241363012", "GGB241489002"];
const TAGO_BATCH_MAX = 5;

type RouteFreshness = {
  fetchedAt: string;
  stale: boolean;
  refreshSeconds: number;
};

type BusCacheFile = {
  mode: "live";
  collected_at: string;
  buses: LiveBus[];
  routes: Record<string, RouteFreshness>;
  haltDay: string;
};

let routesCache: Route[] | null = null;
const shapeCache = new Map<string, Route>();
let lookupCache: Record<string, [number, number, string]> | null = null;
let buses: LiveBus[] = [];
let collectedAt = "";
let mode: "live" | "snapshot" = "snapshot";
let seedJob: Promise<void> | undefined;
let sawLive = false;
const routeFreshness = new Map<string, RouteFreshness>();
const lastSeq = new Map<string, number>();
let gbisHaltDay = "";
let retryAfterMs = 0;
const gbisRouteRetry = new Map<string, number>();
let tagoRetryAfterMs = 0;
const tagoRouteRetry = new Map<string, number>();
const refreshJobs = new Map<string, Promise<void>>();
let saveQueue = Promise.resolve();

type TransitSource = { base: string; apiKey: string };

// Direct mode is for a standalone server. Distributed production uses
// the relay Durable Object for cross-instance accounting and shared data.
let directDay = "";
let directCalls = 0;
function reserveDirectLocation() {
  const day = seoulDay();
  if (directDay !== day) {
    directDay = day;
    directCalls = 0;
  }
  if (directCalls >= 850) return false;
  directCalls++;
  return true;
}

function localHost(host: string) {
  const name = host.split(",")[0]?.trim().split(":")[0]?.toLowerCase() ?? "";
  return !name || name === "localhost" || name === "127.0.0.1" || name === "::1" || name.endsWith(".local");
}

function locationSource(host: string, snapshot: boolean): TransitSource | null {
  const flag = process.env.OSAN_LIVE_BUSES?.trim();
  if (snapshot || process.env.OSAN_DISABLE_LIVE_BUSES?.trim() === "1" || flag === "0") return null;
  if (flag !== "1" && localHost(host)) return null;
  const base = busProxyBase(host);
  const apiKey = base ? "" : gbisKey();
  return base || apiKey ? { base, apiKey } : null;
}

function seoulHour(at = new Date()) {
  const hour = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Seoul", hour: "2-digit", hourCycle: "h23" }).format(at);
  return Number(hour);
}

function seoulDay(at = new Date()) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul", year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

function night() {
  const hour = seoulHour();
  return hour < 6 || hour >= 23;
}

async function loadRoutes() {
  if (routesCache) return routesCache;
  const raw = JSON.parse(await readFile(path.join(DATA, "bus_routes.json"), "utf8")) as { routes: Route[] };
  routesCache = raw.routes.map((route) => ({ ...route, stops: route.stops ?? [] }));
  return routesCache;
}

async function loadShape(route: Route) {
  const cached = shapeCache.get(route.id);
  if (cached) return cached;
  const raw = JSON.parse(await readFile(path.join(DATA, "bus_shapes", `${route.id}.json`), "utf8")) as Route;
  const shaped = { ...route, stops: raw.stops ?? [] };
  shapeCache.set(route.id, shaped);
  return shaped;
}

async function loadLookup() {
  if (lookupCache) return lookupCache;
  const raw = JSON.parse(await readFile(path.join(DATA, "bus_stop_lookup.json"), "utf8")) as {
    stops: Record<string, [number, number, string]>;
  };
  lookupCache = raw.stops;
  return lookupCache;
}

function nextStopName(route: Route | undefined, seq: number, fallback: string) {
  if (!route) return fallback;
  const ordered = [...route.stops].sort((a, b) => a.seq - b.seq);
  const next = ordered.find((stop) => stop.seq > seq);
  return next?.name || fallback;
}

async function locate(route: Route | undefined, stationSeq: number, stationId: string) {
  const stops = route?.stops ?? [];
  const exact = stops.find(
    (stop) => Number(stop.seq) === Number(stationSeq) && String(stop.gbis_station_id) === String(stationId),
  );
  if (exact) return { lat: exact.lat, lon: exact.lon, name: exact.name, seq: exact.seq };
  const sameStation = stops.find((stop) => String(stop.gbis_station_id) === String(stationId));
  if (sameStation) return { lat: sameStation.lat, lon: sameStation.lon, name: sameStation.name, seq: sameStation.seq };
  const lookup = await loadLookup();
  const hit = lookup[String(stationId)];
  if (!hit) return null;
  return { lat: hit[0], lon: hit[1], name: hit[2], seq: stationSeq };
}

function meters(lat1: number, lon1: number, lat2: number, lon2: number) {
  const toRad = (value: number) => (value * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function snapStop(route: Route, lat: number, lon: number, previousSeq: number | undefined) {
  const ranked = route.stops
    .map((stop) => ({ stop, dist: meters(lat, lon, stop.lat, stop.lon) }))
    .sort((a, b) => a.dist - b.dist);
  const close = ranked.filter((item) => item.dist <= 40);
  const pool = close.length ? close : ranked.slice(0, 1);
  if (!pool.length) return null;
  if (previousSeq != null) {
    const ahead = pool.filter((item) => item.stop.seq >= previousSeq).sort((a, b) => a.stop.seq - b.stop.seq || a.dist - b.dist);
    if (ahead.length) return ahead[0].stop;
  }
  return pool[0].stop;
}

function asList<T>(value: T | T[] | null | undefined): T[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

async function seedSnapshot() {
  try {
    const cached = JSON.parse(await readFile(CACHE_PATH, "utf8")) as BusCacheFile;
    if (cached.mode === "live" && Array.isArray(cached.buses) && cached.buses.length) {
      buses = cached.buses;
      collectedAt = cached.collected_at;
      mode = "live";
      sawLive = true;
      gbisHaltDay = cached.haltDay ?? "";
      for (const [routeId, freshness] of Object.entries(cached.routes ?? {})) routeFreshness.set(routeId, freshness);
      return;
    }
  } catch {
    // No reusable live cache yet.
  }
  // A bundled demo snapshot must never supply a timestamp or running counts.
}

async function saveLiveCache() {
  if (!sawLive) return;
  const payload: BusCacheFile = {
    mode: "live",
    collected_at: collectedAt,
    buses,
    routes: Object.fromEntries(routeFreshness.entries()),
    haltDay: gbisHaltDay,
  };
  try {
    await mkdir(path.dirname(CACHE_PATH), { recursive: true });
    await writeFile(CACHE_PATH, JSON.stringify(payload));
  } catch {
    // Cache is optional; the in-memory copy still serves this process.
  }
}

function headerValue(headers: Headers, name: string) {
  return headers.get(name) ?? headers.get(name.toLowerCase()) ?? "";
}

function parseTime(value: string) {
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : 0;
}

function fallbackRefreshSeconds(tago: boolean, selected: boolean) {
  if (tago) return selected ? 30 : 60;
  return night() ? 360 : 120;
}

function refreshInterval(headers: Headers, tago: boolean, selected: boolean) {
  const value = Number(headerValue(headers, tago ? "X-TAGO-Refresh-Seconds" : "X-GBIS-Refresh-Seconds"));
  const floor = fallbackRefreshSeconds(tago, selected);
  return Number.isFinite(value) && value > 0 && (!tago || value <= 86_400) ? Math.max(floor, value) : floor;
}

function freshnessFrom(headers: Headers, queryTime: string, tago: boolean, selected: boolean): RouteFreshness {
  const fetchedHeader = headerValue(headers, "X-Fetched-At");
  const rawAge = headerValue(headers, "X-Age").trim();
  const stamp = parseTime(fetchedHeader) || parseTime(queryTime);
  const age = rawAge ? Number(rawAge) : NaN;
  const estimated = Number.isFinite(age) && age >= 0 ? Date.now() - age*1000 : Infinity;
  const time = Math.min(stamp || Infinity, estimated);
  if (!Number.isFinite(time) || time > Date.now()+30_000) throw new Error("Invalid location timestamp");
  const fetchedAt = new Date(time).toISOString();
  const stale = headerValue(headers, "X-Stale") === "1" || headers.get("X-Cache") === "STALE" || !currentPosition(fetchedAt);
  return { fetchedAt, stale, refreshSeconds: refreshInterval(headers, tago, selected) };
}

// The shared relay returns a route-scoped 503 when it has no cached position
// and this route is still cooling down. Unknown failures stay service-wide.
function isRouteBackoff(headers: Headers, text: string) {
  const used = headers.get("X-GBIS-Budget-Used");
  const limit = headers.get("X-GBIS-Budget-Limit");
  if (!used || !limit || !/^\d+$/.test(used) || !/^\d+$/.test(limit) ||
      !Number.isSafeInteger(Number(limit)) || Number(used) >= Number(limit)) return false;
  const called = headers.get("X-GBIS-Upstream-Called");
  const reason = headers.get("X-Stale-Reason");
  if ((called !== null && called !== "0") || (reason !== null && reason !== "error-backoff")) return false;
  try {
    return JSON.parse(text)?.reason === "error-backoff" && !gatewayCode(text);
  } catch { return false; }
}

function gbisPaused(routeId: string) {
  return Date.now() < Math.max(retryAfterMs, gbisRouteRetry.get(routeId) ?? 0);
}

async function fetchGbisRoute(route: Route, source: TransitSource, selected: boolean) {
  const shaped = await loadShape(route);
  if (!shaped.gbis_route_id) return { buses: [] as LiveBus[], freshness: null as RouteFreshness | null };
  if (gbisHaltDay === seoulDay()) throw new Error("22");
  if (gbisPaused(route.id)) throw new Error("retry");
  gbisRouteRetry.delete(route.id);
  const routeId = shaped.gbis_route_id;
  if (!source.base && !reserveDirectLocation()) throw new Error("22");
  const url = source.base ? source.base + "/gbis/location?routeId=" + encodeURIComponent(routeId)
    : dataGoKrUrl(GBIS_URL, source.apiKey, { routeId, format: "json" });
  const response = await fetchGatewayText(url, 12000);
  const text = response.text;
  if (response.status === 503 || response.status === 429) {
    const retryAfter = Number(headerValue(response.headers, "Retry-After"));
    const until = Date.now() + (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 30) * 1000;
    if (source.base && response.status === 503 && isRouteBackoff(response.headers, text)) {
      gbisRouteRetry.set(route.id, until);
    } else {
      // A second in-flight failure must not shorten the shared cooldown.
      retryAfterMs = Math.max(retryAfterMs, until);
    }
    throw new Error(String(response.status));
  }
  const code = gatewayCode(text);
  if (code === "22") {
    gbisHaltDay = seoulDay();
    throw new Error("22");
  }
  if (code === "4" || code === "04") {
    return {
      buses: [] as LiveBus[],
      freshness: freshnessFrom(response.headers, "", false, selected),
    };
  }
  if (code && code !== "0" && code !== "00") throw new Error(code);
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const payload = JSON.parse(text) as {
    response?: {
      msgHeader?: { queryTime?: string };
      msgBody?: { queryTime?: string; busLocationList?: Record<string, unknown> | Array<Record<string, unknown>> };
    };
  };
  const rows = asList(payload.response?.msgBody?.busLocationList);
  const queryTime = payload.response?.msgHeader?.queryTime || payload.response?.msgBody?.queryTime || "";
  const freshness = freshnessFrom(response.headers, queryTime, false, selected);
  const located: LiveBus[] = [];
  for (const row of rows) {
    const stationSeq = Number(row.stationSeq);
    const stationId = String(row.stationId ?? "");
    const point = await locate(shaped, stationSeq, stationId);
    if (!point) continue;
    const village = shaped.is_village || Number(row.routeTypeCd) === 30;
    const id = String(row.vehId ?? row.plateNo ?? `${shaped.id}-${stationId}`);
    lastSeq.set(id, point.seq);
    located.push({
      id,
      route_id: shaped.id,
      route_no: shaped.route_no,
      is_village: village,
      plate_no: String(row.plateNo ?? ""),
      lat: point.lat,
      lon: point.lon,
      station_name: point.name,
      next_stop: nextStopName(shaped, point.seq, point.name),
      collected_at: freshness.fetchedAt,
    });
  }
  return { buses: located, freshness };
}

function tagoItems(payload: unknown) {
  const body = (payload as { response?: { body?: { items?: { item?: Record<string, unknown> | Array<Record<string, unknown>> } | string } } })?.response?.body;
  const items = body?.items;
  if (!items || typeof items === "string") return [] as Array<Record<string, unknown>>;
  return asList(items.item);
}

async function busesFromTago(route: Route, payload: unknown, fetchedAt: string) {
  const shaped = await loadShape(route);
  const located: LiveBus[] = [];
  for (const row of tagoItems(payload)) {
    const lat = Number(row.gpslati);
    const lon = Number(row.gpslong);
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const plate = String(row.vehicleno ?? "");
    const id = plate || `${shaped.id}-${located.length}`;
    const stop = snapStop(shaped, lat, lon, lastSeq.get(id));
    if (stop) lastSeq.set(id, stop.seq);
    located.push({
      id,
      route_id: shaped.id,
      route_no: shaped.route_no,
      is_village: shaped.is_village,
      plate_no: plate,
      lat: stop?.lat ?? lat,
      lon: stop?.lon ?? lon,
      station_name: stop?.name || String(row.nodenm ?? ""),
      next_stop: stop ? nextStopName(shaped, stop.seq, stop.name) : String(row.nodenm ?? ""),
      collected_at: fetchedAt,
    });
  }
  return located;
}

function holdTago(headers: Headers) {
  const now = Date.now();
  const raw = headerValue(headers, "Retry-After").trim();
  const until = /^\d+$/.test(raw) ? now + Number(raw) * 1000 :
    /^[a-z]{3,9},? /i.test(raw) ? Date.parse(raw) : NaN;
  // The relay uses 60s on empty batches. Ignore invalid values and cap
  // valid dates at one day, like the relay's own upstream retry guard.
  const retry = Number.isSafeInteger(until) && until > now ? Math.min(until, now + 86_400_000) : now + 60_000;
  tagoRetryAfterMs = Math.max(tagoRetryAfterMs, retry);
}

type TagoResult = {
  routeId?: string;
  status?: number;
  fetchedAt?: string | null;
  ageSeconds?: number | null;
  stale?: boolean | null;
  data?: unknown;
};

async function refreshTago(routes: Route[], base: string, selected: boolean) {
  if (!routes.length || Date.now() < tagoRetryAfterMs) return;
  const ids = routes.map(route => route.tago_route_id!);
  const single = routes.length === 1;
  const url = single ? base + "/tago/location?routeId=" + encodeURIComponent(ids[0])
    : base + "/tago/locations?" + new URLSearchParams({ routeIds: ids.join(",") });
  const pending = new Set(routes.map(route => route.id));
  let seconds = fallbackRefreshSeconds(true, selected);
  try {
    const response = await fetchGatewayText(url, 12000);
    if (response.status === 429 || response.status === 503) {
      holdTago(response.headers);
      pending.clear(); // Service-wide Retry-After takes precedence.
      return;
    }
    if (!response.ok) return;
    seconds = refreshInterval(response.headers, true, selected);
    const payload = JSON.parse(response.text) as { routes?: TagoResult[] };
    await Promise.allSettled(routes.map(async route => {
      let data: unknown = payload;
      let freshness: RouteFreshness;
      if (single) {
        freshness = freshnessFrom(response.headers, "", true, selected);
      } else {
        const item = payload.routes?.find(row => row?.routeId === route.tago_route_id);
        if (item?.status !== 200 || !item.data) return;
        const stamp = parseTime(item.fetchedAt ?? "");
        const now = Date.now();
        if (!stamp || stamp > now + 30_000) return;
        const ageMs = Math.max((item.ageSeconds ?? 0) * 1000, now - stamp);
        if (!Number.isFinite(ageMs)) return;
        data = item.data;
        freshness = {
          fetchedAt: new Date(Math.min(stamp, now - ageMs)).toISOString(),
          stale: Boolean(item.stale) || ageMs >= POSITION_TTL,
          refreshSeconds: seconds,
        };
      }
      mergeRoute(route.id, await busesFromTago(route, data, freshness.fetchedAt), freshness);
      if (!freshness.stale) pending.delete(route.id);
    }));
  } finally {
    // HTTP 200 can mean only one route succeeded. Missing, stale and failed
    // routes have no usable new timestamp, so delay them from this attempt.
    const until = Date.now() + seconds * 1000;
    for (const id of pending) tagoRouteRetry.set(id, until);
  }
}

function mergeRoute(routeId: string, incoming: LiveBus[], freshness: RouteFreshness | null) {
  if (!sawLive) buses = [];
  buses = buses.filter((bus) => bus.route_id !== routeId).concat(incoming);
  if (freshness) routeFreshness.set(routeId, freshness);
  sawLive = true;
  mode = "live";
  const times = [...routeFreshness.values()].map((item) => parseTime(item.fetchedAt)).filter(Boolean);
  collectedAt = times.length ? new Date(Math.min(...times)).toISOString() : (incoming[0]?.collected_at ?? new Date().toISOString());
}

function routeDue(route: Route, selected: boolean) {
  const freshness = routeFreshness.get(route.id);
  if (!freshness) return true;
  const ttlMs = Math.max(fallbackRefreshSeconds(Boolean(route.tago_route_id), selected), freshness.refreshSeconds || 0) * 1000;
  const fetched = parseTime(freshness.fetchedAt);
  return !fetched || Date.now() - fetched >= ttlMs;
}

async function refreshGbis(route: Route, source: TransitSource, selected: boolean) {
  const live = await fetchGbisRoute(route, source, selected);
  mergeRoute(route.id, live.buses, live.freshness);
}

async function mapPool<T>(items: T[], limit: number, worker: (item: T) => Promise<void>) {
  let index = 0;
  async function run() {
    while (index < items.length) {
      const current = items[index];
      index += 1;
      await worker(current);
    }
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, () => run()));
}

async function refreshRoutes(routes: Route[], source: TransitSource, selected: boolean) {
  const tago = source.base ? routes.filter((route) => route.tago_route_id) : [];
  const gbis = routes.filter((route) => !route.tago_route_id);
  // A TAGO outage cannot block a village bus served by GBIS, or vice
  // versa. Both loaders maintain their own retry deadlines.
  await Promise.allSettled([
    refreshTago(tago.slice(0, TAGO_BATCH_MAX), source.base, selected),
    mapPool(gbis, 2, async route => {
      try {
        await refreshGbis(route, source, selected);
      } catch {
        // Backoff and quota are checked again before each queued call.
      }
    }),
  ]);
}

function routesToRefresh(routes: Route[], options: { routeId?: string; village?: boolean; routeIds?: string[] }) {
  if (options.routeId) {
    const selected = routes.find((route) => route.id === options.routeId || route.gbis_route_id === options.routeId);
    return selected ? [selected] : [];
  }
  if (options.routeIds) {
    const ids = new Set(options.routeIds.slice(0, 3));
    return routes.filter((route) => ids.has(route.id));
  }
  const ids = new Set(options.village ? VILLAGE_ROUTE_IDS : DEFAULT_ROUTE_IDS);
  return routes.filter((route) => ids.has(route.id));
}

export async function getBusFeed(options: { routeId?: string; village?: boolean; routeIds?: string[]; snapshot?: boolean; host?: string }) {
  await (seedJob ??= seedSnapshot().catch(error => { seedJob = undefined; throw error; }));
  const routes = await loadRoutes();
  const live = locationSource(options.host ?? "", Boolean(options.snapshot));
  const selected = Boolean(options.routeId);

  if (live) {
    const due = routesToRefresh(routes, options).filter((route) => {
      if (route.tago_route_id) {
        if (!live.base || Date.now() < Math.max(tagoRetryAfterMs, tagoRouteRetry.get(route.id) ?? 0)) return false;
        tagoRouteRetry.delete(route.id);
      }
      if (!route.tago_route_id && (gbisPaused(route.id) || gbisHaltDay === seoulDay())) return false;
      return routeDue(route, selected);
    });
    // Share overlapping lines, without letting a concurrent refresh of
    // an unrelated route swallow a rider's first request for this platform.
    const missing = due.filter(route => !refreshJobs.has(route.id));
    if (missing.length) {
      const job = refreshRoutes(missing, live, selected)
        .then(() => { saveQueue = saveQueue.then(saveLiveCache); return saveQueue; })
        .catch(error => { sanitizeError(error, live.apiKey); })
        .finally(() => { for (const route of missing) refreshJobs.delete(route.id); });
      for (const route of missing) refreshJobs.set(route.id, job);
    }
    await Promise.all(new Set(due.map(route => refreshJobs.get(route.id))));
  }

  // A warm server may contain positions from many other requests. Scope
  // freshness and visible vehicles together so a forgotten line can neither
  // suppress this platform nor appear as a live bus on the wrong route.
  const scoped = !!options.routeId || !!options.routeIds || options.village;
  const requested = scoped ? routesToRefresh(routes, options) : routes;
  const now = Date.now();
  const shown = new Map<string, number>();
  let staleRoutes = 0;
  for (const route of requested) {
    const sample = routeFreshness.get(route.id);
    if (!sample || mode !== "live") continue;
    if (sample.stale || !currentPosition(sample.fetchedAt,now)) {
      staleRoutes++;
      continue;
    }
    shown.set(route.id, parseTime(sample.fetchedAt));
  }
  const oldest = shown.size ? Math.min(...shown.values()) : 0;
  const shownAt = oldest ? new Date(oldest).toISOString() : "";
  const visible = buses.filter(bus => shown.has(bus.route_id) && currentPosition(bus.collected_at,now));
  const running = new Map<string, number>();
  for (const bus of visible) running.set(bus.route_id, (running.get(bus.route_id) ?? 0) + 1);
  return {
    collected_at: shownAt,
    mode,
    tag: null,
    stale: !shown.size,
    stale_routes: staleRoutes,
    age_seconds: oldest ? Math.round(Math.max(0,now-oldest)/1000) : null,
    hide_positions: !shown.size,
    buses: visible,
    routes: routes.map((route) => ({
      id: route.id,
      route_no: route.route_no,
      is_village: route.is_village,
      tago: Boolean(route.tago_route_id),
      position_at: shown.has(route.id) ? routeFreshness.get(route.id)!.fetchedAt : null,
      running: shown.has(route.id) ? running.get(route.id) ?? 0 : null,
    })),
  };
}
