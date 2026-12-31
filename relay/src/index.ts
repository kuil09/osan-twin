import { GBIS_ROUTES, GBIS_STOPS, TAGO_ROUTES } from "./allowlist";
import { xmlToJson } from "./xml";
import { KMA_BASE, KMA_GRIDS, KMA_PATHS, DEFAULT_GRID, kmaBaseTime } from "./kma";
import { ItsCache } from "./its";
import { safetyConfig, safetyFeed, type SafetyEnv } from "./safekorea";
export { SafetySmsCache } from "./safekorea";
import { hrfcoSecrets, hrfcoCachedWaterlevel } from "./hrfco";
export { HrfcoCache } from "./hrfco";
export { TrafficCameraCache } from "./traffic-cameras";
import { GbisCache } from "./gbis";
import { TagoCache, TAGO_BATCH_MAX } from "./tago";
import { TAGO_ROUTE_CITY } from "./tago-routes";

export { ItsCache };
export { GbisCache };
export { TagoCache };

const API = "https://apis.data.go.kr";
const TAGO_CITY = "31140"; // 오산시 in TAGO (31240 is 화성시)
const AIR_STATIONS = new Set(["오산동"]);
const MAX_BODY_BYTES = 5 * 1024 * 1024;

type Target = {
  url: string;
  params: Record<string, string>;
  ttl: number;
  kma?: boolean;
};
type Resolved = Target | Response;

const CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "Accept, Content-Type",
  "Access-Control-Expose-Headers": "X-Cache, Retry-After",
};

function json(body: unknown, status = 200, extra: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "no-store",
      ...CORS,
      ...extra,
    },
  });
}

function error(status: number, message: string, extra: Record<string, string> = {}): Response {
  return json({ error: message }, status, extra);
}

function obj(v: unknown): Record<string, unknown> | undefined {
  return v !== null && typeof v === "object" && !Array.isArray(v)
    ? (v as Record<string, unknown>)
    : undefined;
}

// The stored credential is currently URL-encoded, although it was expected to be
// decoded. Normalize exactly as the existing collector does, then encode once.
function decodedKey(env: Env): string {
  const raw = env.DATA_GO_KR_KEY;
  if (!raw) throw new Error("Missing credential");
  return /^(?:[^%]|%[0-9a-fA-F]{2})+$/.test(raw) ? decodeURIComponent(raw) : raw;
}

function kmaKey(env: Env): string {
  const key = env.KMA_AUTHKEY?.replace(/\s/g, "");
  if (!key) throw new Error("Missing credential");
  return key;
}

function variants(env: Env): string[] {
  const values = new Set<string>();
  const credentials: string[] = [];
  if (env.DATA_GO_KR_KEY) credentials.push(env.DATA_GO_KR_KEY, decodedKey(env));
  if (env.KMA_AUTHKEY) credentials.push(env.KMA_AUTHKEY, env.KMA_AUTHKEY.replace(/\s/g, ""));
  const its = (env as unknown as { ITS_API_KEY?: string }).ITS_API_KEY;
  if (its) credentials.push(its, its.trim());
  const cctv = (env as Env & { ITS_CCTV_API_KEY?: string }).ITS_CCTV_API_KEY;
  if (cctv) credentials.push(cctv, cctv.trim());
  credentials.push(...hrfcoSecrets(env));
  const smsKey = (env as Env & SafetyEnv).SAFEKOREA_API_KEY;
  if (smsKey) credentials.push(smsKey);
  for (const k of credentials) {
    values.add(k);
    values.add(encodeURIComponent(k));
    values.add(new URLSearchParams({ k }).toString().slice(2));
    values.add(encodeURIComponent(encodeURIComponent(k)));
    values.add(JSON.stringify(k).slice(1, -1));
  }
  return [...values].filter(Boolean).sort((a, b) => b.length - a.length);
}

function redactString(s: string, keys: string[]): string {
  let out = s;
  for (const k of keys) out = out.split(k).join("[REDACTED]");
  return out
    .replace(/((?:serviceKey|authKey|apiKey)=)[^&\s"'<>]+/gi, "$1[REDACTED]")
    .replace(/(api\.hrfco\.go\.kr\/)[^/\s"'<>]+/gi, "$1[REDACTED]");
}

function redact(v: unknown, keys: string[]): unknown {
  if (typeof v === "string") return redactString(v, keys);
  if (Array.isArray(v)) return v.map((x) => redact(x, keys));
  const o = obj(v);
  if (o) {
    return Object.fromEntries(
      Object.entries(o).map(([k, x]) => [redactString(k, keys), redact(x, keys)]),
    );
  }
  return v;
}

function checkParams(q: URLSearchParams, allowed: string[]): string | null {
  const seen = new Set<string>();
  for (const [name] of q) {
    if (!allowed.includes(name)) return "Unsupported query parameter";
    if (seen.has(name)) return "Duplicate query parameter";
    seen.add(name);
  }
  return null;
}

function pagination(q: URLSearchParams): Record<string, string> | null {
  const page = q.get("pageNo") ?? "1";
  const rows = q.get("numOfRows") ?? "500";
  if (!/^[1-9][0-9]{0,3}$/.test(page)) return null;
  if (!/^[1-9][0-9]{0,2}$/.test(rows) || Number(rows) > 500) return null;
  return { pageNo: page, numOfRows: rows };
}

function tagoRoutes(q = new URLSearchParams()): Resolved {
  const p = pagination(q);
  if (!p) return error(400, "Invalid pagination");
  return {
    url: API + "/1613000/BusRouteInfo/GetRouteNoList",
    params: { cityCode: TAGO_CITY, _type: "json", ...p },
    ttl: 43200,
  };
}

const GBIS_HEADERS = [
  "X-Cache",
  "Retry-After",
  "X-Fetched-At",
  "X-Age",
  "X-Stale",
  "X-Stale-Reason",
  "X-Empty",
  "X-GBIS-Upstream-Called",
  "X-GBIS-Refresh-Seconds",
  "X-GBIS-Active-Keys",
  "X-GBIS-Budget-Used",
  "X-GBIS-Budget-Limit",
];

const PATHS = new Set([
  "/gbis/location",
  "/gbis/arrival",
  "/airkorea",
  "/nmc/pharmacy",
  "/nmc/clinic",
  "/tago/location",
  "/tago/routes",
  "/tago/locations",
  ...KMA_PATHS,
  "/health",
  "/its/traffic",
  "/its/events",
  "/its/cameras",
  "/hrfco/waterlevel",
  "/safekorea/sms",
]);

function resolve(path: string, q: URLSearchParams): Resolved {
  switch (path) {
    case "/kma/ncst":
    case "/kma/ultrafcst":
    case "/kma/vilage": {
      const bad = checkParams(q, ["nx", "ny"]);
      if (bad) return error(400, bad);
      let nx = String(DEFAULT_GRID.nx);
      let ny = String(DEFAULT_GRID.ny);
      if (q.has("nx") || q.has("ny")) {
        if (!q.has("nx") || !q.has("ny")) return error(400, "nx and ny must be provided together");
        nx = q.get("nx") ?? "";
        ny = q.get("ny") ?? "";
      }
      if (!KMA_GRIDS.has(nx + "," + ny)) {
        return json({
          error: "nx and ny are not an allowed Osan grid cell",
          allowed: [...KMA_GRIDS].map((cell) => {
            const [x, y] = cell.split(",").map(Number);
            return { nx: x, ny: y };
          }),
        }, 400);
      }
      const op =
        path === "/kma/ncst"
          ? "getUltraSrtNcst"
          : path === "/kma/ultrafcst"
            ? "getUltraSrtFcst"
            : "getVilageFcst";
      return {
        url: KMA_BASE + "/" + op,
        params: {
          pageNo: "1",
          numOfRows: "1000",
          dataType: "JSON",
          ...kmaBaseTime(path, Date.now()),
          nx,
          ny,
        },
        ttl: path === "/kma/vilage" ? 1800 : 600,
        kma: true,
      };
    }
    case "/gbis/location": {
      const bad = checkParams(q, ["routeId"]);
      if (bad) return error(400, bad);
      const id = q.get("routeId") ?? "";
      if (!GBIS_ROUTES.has(id)) return error(400, "routeId is not an allowed Osan route");
      return {
        url: API + "/6410000/buslocationservice/v2/getBusLocationListv2",
        params: { routeId: id, format: "json" },
        ttl: 25,
      };
    }
    case "/gbis/arrival": {
      const bad = checkParams(q, ["stationId"]);
      if (bad) return error(400, bad);
      const id = q.get("stationId") ?? "";
      if (!GBIS_STOPS.has(id)) return error(400, "stationId is not an allowed Osan stop");
      return {
        url: API + "/6410000/busarrivalservice/v2/getBusArrivalListv2",
        params: { stationId: id, format: "json" },
        ttl: 30,
      };
    }
    case "/airkorea": {
      const bad = checkParams(q, ["stationName"]);
      if (bad) return error(400, bad);
      const station = (q.get("stationName") ?? "오산동").normalize("NFC");
      if (!AIR_STATIONS.has(station)) return error(400, "stationName is not an allowed Osan station");
      return {
        url: API + "/B552584/ArpltnInforInqireSvc/getMsrstnAcctoRltmMesureDnsty",
        params: {
          returnType: "json",
          numOfRows: "5",
          pageNo: "1",
          stationName: station,
          dataTerm: "DAILY",
          ver: "1.3",
        },
        ttl: 600,
      };
    }
    case "/nmc/pharmacy":
    case "/nmc/clinic": {
      const bad = checkParams(q, ["pageNo", "numOfRows"]);
      if (bad) return error(400, bad);
      const p = pagination(q);
      if (!p) return error(400, "Invalid pagination: pageNo must be 1-9999 and numOfRows 1-500");
      return {
        url:
          path === "/nmc/pharmacy"
            ? API + "/B552657/ErmctInsttInfoInqireService/getParmacyListInfoInqire"
            : API + "/B552657/HsptlAsembySearchService/getHsptlMdcncListInfoInqire",
        // Native NMC XML preserves leading zeroes in opening hours.
        params: { Q0: "경기도", Q1: "오산시", ...p },
        ttl: 43200,
      };
    }
    case "/tago/location": {
      const bad = checkParams(q, ["routeId"]);
      if (bad) return error(400, bad);
      const raw = q.get("routeId") ?? "";
      const id = GBIS_ROUTES.has(raw) ? "GGB" + raw : raw;
      if (!/^[A-Za-z0-9_-]{1,32}$/.test(id)) return error(400, "Invalid routeId");
      return {
        url: API + "/1613000/BusLcInfo/GetRouteAcctoBusLcList",
        params: { _type: "json", cityCode: TAGO_ROUTE_CITY.get(id) ?? TAGO_CITY, routeId: id, pageNo: "1", numOfRows: "500" },
        ttl: 25,
      };
    }
    case "/tago/routes": {
      const bad = checkParams(q, ["pageNo", "numOfRows"]);
      if (bad) return error(400, bad);
      return tagoRoutes(q);
    }
    default:
      return error(404, "Not found");
  }
}

async function readBounded(res: Response): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_BODY_BYTES) {
        await reader.cancel();
        throw new Error("Upstream response too large");
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const c of chunks) {
    bytes.set(c, offset);
    offset += c.byteLength;
  }
  return new TextDecoder().decode(bytes).replace(/^\uFEFF/, "").trim();
}

function isSuccess(data: unknown, status: number): boolean {
  if (status < 200 || status >= 300) return false;
  const root = obj(data);
  if (!root || root.OpenAPI_ServiceResponse) return false;
  const response = obj(root.response) ?? root;
  const header = obj(response.header) ?? obj(response.msgHeader);
  if (!header) return false;
  return ["0", "00", "3", "03", "4", "04"].includes(String(header.resultCode));
}

type Result = { data: unknown; status: number; text: string };

async function upstream(target: Target, env: Env): Promise<Result> {
  const query = Object.entries(target.params)
    .map(([k, v]) => encodeURIComponent(k) + "=" + encodeURIComponent(v))
    .join("&");
  const auth = target.kma
    ? "authKey=" + encodeURIComponent(kmaKey(env))
    : "serviceKey=" + encodeURIComponent(decodedKey(env));
  const url = target.url + "?" + auth + "&" + query;
  const keys = variants(env);

  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, {
        method: "GET",
        redirect: "manual",
        headers: { "User-Agent": "osan-digital-twin/2.0", Accept: "application/json, application/xml" },
        signal: AbortSignal.timeout(15000),
      });
      const text = redactString(await readBounded(res), keys);
      let data: unknown;
      try {
        data = text.startsWith("<") ? xmlToJson(text) : JSON.parse(text);
      } catch {
        data = target.kma
          ? { error: "KMA returned a non-JSON response", upstreamStatus: res.status, upstreamBody: text }
          : { error: "Upstream returned an invalid response", upstreamStatus: res.status };
      }
      data = redact(data, keys);
      // Follow the convention of flagging a redirect as a bad gateway; do not
      // expose Location headers that could contain the credential.
      const status = res.status >= 300 && res.status < 400 ? 502 : res.status;
      return { data, status, text: JSON.stringify(data) };
    } catch (e) {
      if (attempt >= 1) {
        const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
        const status = timeout ? 504 : 502;
        const data = { error: timeout ? "Upstream request timed out" : "Upstream request failed" };
        return { data, status, text: JSON.stringify(data) };
      }
    }
  }
}

async function cached(origin: string, target: Target, env: Env, ctx: ExecutionContext): Promise<Response> {
  const cache = caches.default;
  const keyUrl = new URL("/__proxy_cache/v1", origin);
  keyUrl.searchParams.set("source", target.url);
  for (const [k, v] of Object.entries(target.params).sort(([a], [b]) => a.localeCompare(b))) {
    keyUrl.searchParams.set(k, v);
  }
  const key = new Request(keyUrl.toString(), { method: "GET" });

  try {
    const hit = await cache.match(key);
    if (hit) {
      const expires = Number(hit.headers.get("X-Cache-Expires"));
      if (expires > Date.now()) {
        const remaining = Math.max(0, Math.floor((expires - Date.now()) / 1000));
        const res = new Response(hit.body, hit);
        res.headers.set("X-Cache", "HIT");
        res.headers.set("Cache-Control", "public, max-age=" + remaining);
        return res;
      }
      await hit.body?.cancel();
    }
  } catch {
    console.error(JSON.stringify({ message: "cache read failed" }));
  }

  const result = await upstream(target, env);
  let success = isSuccess(result.data, result.status);
  if (target.kma && success) {
    const header = obj(obj(obj(result.data)?.response)?.header);
    // Do not retain "no data" responses while a new KMA forecast is being published.
    success = ["0", "00"].includes(String(header?.resultCode));
  }
  if (!success) {
    console.error(JSON.stringify({
      message: "upstream error",
      source: new URL(target.url).pathname,
      status: result.status,
    }));
    const status = result.status;
    return new Response(result.text, {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
        "X-Cache": "BYPASS",
        ...CORS,
      },
    });
  }

  const response = new Response(result.text, {
    status: result.status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "public, max-age=" + target.ttl,
      "X-Cache-Expires": String(Date.now() + target.ttl * 1000),
      "X-Cache": "MISS",
      ...CORS,
    },
  });
  const copy = response.clone();
  ctx.waitUntil(
    cache.put(key, copy).catch(() => {
      console.error(JSON.stringify({ message: "cache write failed" }));
    }),
  );
  return response;
}


const TAGO_EXPOSE =
  "X-Cache, Retry-After, X-Fetched-At, X-Age, X-Stale, X-Stale-Reason, X-Empty, " +
  "X-TAGO-Upstream-Called, X-TAGO-Refresh-Seconds, X-TAGO-Active-Keys, X-TAGO-Budget-Used, X-TAGO-Budget-Limit, X-TAGO-City-Code";

type TagoItem = {
  id: string;
  status: number;
  cache: string;
  fetchedAt?: number;
  age?: number;
  stale?: boolean;
  empty?: boolean;
  reason?: string;
  body?: string;
};
type TagoDoReply = {
  ttlSeconds: number;
  activeKeys: number;
  budgetUsed: number;
  budgetLimit: number;
  upstreamCalls: number;
  results: TagoItem[];
};

function tagoHeaders(reply: TagoDoReply, item: TagoItem | undefined): Record<string, string> {
  const h: Record<string, string> = {
    "Content-Type": "application/json; charset=utf-8",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": "no-store",
    ...CORS,
    "Access-Control-Expose-Headers": TAGO_EXPOSE,
    "X-TAGO-Upstream-Called": reply.upstreamCalls > 0 ? "1" : "0",
    "X-TAGO-Refresh-Seconds": String(reply.ttlSeconds),
    "X-TAGO-Active-Keys": String(reply.activeKeys),
    "X-TAGO-Budget-Used": String(reply.budgetUsed),
    "X-TAGO-Budget-Limit": String(reply.budgetLimit),
  };
  if (item) {
    h["X-Cache"] = item.cache;
    if (item.fetchedAt !== undefined) h["X-Fetched-At"] = new Date(item.fetchedAt).toISOString();
    if (item.age !== undefined) h["X-Age"] = String(item.age);
    if (item.stale !== undefined) h["X-Stale"] = item.stale ? "1" : "0";
    if (item.empty !== undefined) h["X-Empty"] = item.empty ? "1" : "0";
    if (item.reason) h["X-Stale-Reason"] = item.reason;
  }
  return h;
}

async function tagoRelay(path: string, url: URL, env: Env): Promise<Response> {
  const q = url.searchParams;
  let service: "location" | "routes" = "location";
  let ids: string[] = [];
  if (path === "/tago/routes") {
    const bad = checkParams(q, ["pageNo", "numOfRows"]);
    if (bad) return error(400, bad);
    const p = pagination(q);
    if (!p) return error(400, "Invalid pagination");
    service = "routes";
    ids = [p.pageNo + ":" + p.numOfRows];
  } else if (path === "/tago/location") {
    const bad = checkParams(q, ["routeId"]);
    if (bad) return error(400, bad);
    const raw = q.get("routeId") ?? "";
    const id = GBIS_ROUTES.has(raw) ? "GGB" + raw : raw;
    if (!TAGO_ROUTE_CITY.has(id)) {
      return error(400, "routeId is not a TAGO route through Osan (village and intercity routes are not in TAGO)");
    }
    ids = [id];
  } else {
    const bad = checkParams(q, ["routeIds"]);
    if (bad) return error(400, bad);
    const raw = (q.get("routeIds") ?? "").split(",").map((x) => x.trim()).filter(Boolean);
    if (!raw.length) return error(400, "routeIds is required");
    if (raw.length > TAGO_BATCH_MAX) return error(400, "At most " + TAGO_BATCH_MAX + " routeIds per request");
    ids = [...new Set(raw.map((x) => (GBIS_ROUTES.has(x) ? "GGB" + x : x)))];
    const unknown = ids.filter((x) => !TAGO_ROUTE_CITY.has(x));
    if (unknown.length) return error(400, "routeIds not in TAGO for Osan: " + unknown.join(","));
  }

  if (!env.DATA_GO_KR_KEY) return error(503, "Service credential is not configured");

  let reply: TagoDoReply;
  try {
    const stub = env.TAGO_CACHE.get(env.TAGO_CACHE.idFromName("tago"));
    const res = await stub.fetch(
      "https://tago-cache/?service=" + service + "&ids=" + encodeURIComponent(ids.join(",")),
    );
    if (!res.ok) throw new Error("do status " + res.status);
    reply = (await res.json()) as TagoDoReply;
  } catch {
    console.error(JSON.stringify({ message: "TAGO cache unavailable" }));
    return error(503, "TAGO cache unavailable");
  }
  const keys = variants(env);

  if (path === "/tago/locations") {
    const routes = reply.results.map((it) => ({
      routeId: it.id,
      cityCode: TAGO_ROUTE_CITY.get(it.id) ?? null,
      status: it.status,
      cache: it.cache,
      fetchedAt: it.fetchedAt !== undefined ? new Date(it.fetchedAt).toISOString() : null,
      ageSeconds: it.age ?? null,
      stale: it.stale ?? null,
      empty: it.empty ?? null,
      reason: it.reason ?? null,
      data: it.body ? JSON.parse(redactString(it.body, keys)) : null,
    }));
    const anyOk = reply.results.some((it) => it.status === 200);
    const allStale = reply.results.every((it) => it.stale);
    const headers = tagoHeaders(reply, undefined);
    headers["X-Cache"] = !anyOk ? "MISS" : allStale ? "STALE" : "HIT";
    if (!anyOk) headers["Retry-After"] = "60";
    return new Response(JSON.stringify({ routes }), { status: anyOk ? 200 : 503, headers });
  }

  const item = reply.results[0];
  const headers = tagoHeaders(reply, item);
  headers["X-TAGO-City-Code"] = service === "location" ? (TAGO_ROUTE_CITY.get(item.id) ?? "") : TAGO_CITY;
  if (item.status !== 200 || !item.body) {
    headers["Retry-After"] = "60";
    return new Response(
      JSON.stringify({ error: "TAGO data is not available yet", reason: item.reason ?? "not fetched" }),
      { status: 503, headers },
    );
  }
  return new Response(redactString(item.body, keys), { status: 200, headers });
}

async function handle(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!PATHS.has(path)) return error(404, "Not found");

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }
  if (request.method !== "GET") return error(404, "Not found");

  if (path === "/safekorea/sms") {
    if (url.search) return json(safetyFeed(), 400);
    const safety = env as Env & SafetyEnv;
    const cache = safety.SAFEKOREA_CACHE;
    if (!cache || !safetyConfig(safety)) return json(safetyFeed(), 503);
    try {
      const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
      const { success } = await env.RATE_LIMITER.limit({ key: ip });
      if (!success) return json(safetyFeed(), 429, { "Retry-After": "60" });
      const stub = cache.get(cache.idFromName("osan-safekorea-sms"));
      const res = await stub.fetch("https://safety-cache/");
      if (!res.ok) return json(safetyFeed(), res.status === 429 ? 429 : 503);
      const text = await res.text();
      if (variants(env).some(token => text.includes(token))) return json(safetyFeed(), 503);
      return json(JSON.parse(text));
    } catch {
      return json(safetyFeed(), 503);
    }
  }

  if (path === "/its/traffic" || path === "/its/events" || path === "/its/cameras") {
    const bad = checkParams(url.searchParams, []);
    if (bad) return error(400, bad);
    try {
      const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
      const { success } = await env.RATE_LIMITER.limit({ key: ip });
      if (!success) return error(429, "Too many requests", { "Retry-After": "60" });
    } catch {
      console.error(JSON.stringify({ message: "rate limiter unavailable" }));
      return error(503, "Rate limiter unavailable");
    }
    if (path === "/its/cameras") {
      const ns = env.CAMERA_CACHE;
      const source = ns.get(ns.idFromName("osan-directory"), {locationHint:"apac"});
      const res = await source.fetch("https://camera-cache/");
      const body = await res.text();
      if (variants(env).some(secret => body.includes(secret))) return json({items:[]},503);
      return new Response(body,{ status:res.status,headers:{
        "Content-Type":"application/json; charset=utf-8",
        "Cache-Control":"no-store","X-Content-Type-Options":"nosniff",...CORS,
      }});
    }
    const service = path === "/its/traffic" ? "traffic" : "events";
    const stub = env.ITS_CACHE.get(env.ITS_CACHE.idFromName("its-" + service));
    const res = await stub.fetch("https://its-cache/?service=" + service);
    const text = redactString(await res.text(), variants(env));
    return new Response(text, {
      status: res.status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
        ...CORS,
      },
    });
  }

  if (path === "/hrfco/waterlevel") {
    const bad = checkParams(url.searchParams, []);
    if (bad || url.search) return error(400, bad ?? "Unsupported query parameter");
    try {
      const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
      const { success } = await env.RATE_LIMITER.limit({ key: ip });
      if (!success) return error(429, "Too many requests", { "Retry-After": "60" });
    } catch {
      console.error(JSON.stringify({ message: "rate limiter unavailable" }));
      return error(503, "Rate limiter unavailable");
    }
    return hrfcoCachedWaterlevel(url, env, ctx, CORS);
  }

  if (path === "/health") {
    const bad = checkParams(url.searchParams, []);
    return bad ? error(400, bad) : json({ ok: true });
  }

  if (path === "/tago/location" || path === "/tago/locations" || path === "/tago/routes") {
    try {
      const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
      const { success } = await env.RATE_LIMITER.limit({ key: ip });
      if (!success) return error(429, "Too many requests", { "Retry-After": "60" });
    } catch {
      console.error(JSON.stringify({ message: "rate limiter unavailable" }));
      return error(503, "Rate limiter unavailable");
    }
    return tagoRelay(path, url, env);
  }

  if (path === "/gbis/location" || path === "/gbis/arrival") {
    const target = resolve(path, url.searchParams);
    if (target instanceof Response) return target;
    try {
      const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
      const { success } = await env.RATE_LIMITER.limit({ key: ip });
      if (!success) return error(429, "Too many requests", { "Retry-After": "60" });
    } catch {
      console.error(JSON.stringify({ message: "rate limiter unavailable" }));
      return error(503, "Rate limiter unavailable");
    }
    if (!env.DATA_GO_KR_KEY) return error(503, "Service credential is not configured");
    const service = path === "/gbis/location" ? "location" : "arrival";
    const id = service === "location" ? target.params.routeId : target.params.stationId;
    try {
      const stub = env.GBIS_CACHE.get(env.GBIS_CACHE.idFromName("gbis"));
      const res = await stub.fetch("https://gbis-cache/?service=" + service + "&id=" + encodeURIComponent(id));
      const text = redactString(await res.text(), variants(env));
      const headers: Record<string, string> = {
        "Content-Type": "application/json; charset=utf-8",
        "X-Content-Type-Options": "nosniff",
        "Cache-Control": "no-store",
        ...CORS,
        "Access-Control-Expose-Headers":
          "X-Cache, Retry-After, X-Fetched-At, X-Age, X-Stale, X-Stale-Reason, X-Empty, " +
          "X-GBIS-Upstream-Called, X-GBIS-Refresh-Seconds, X-GBIS-Active-Keys, X-GBIS-Budget-Used, X-GBIS-Budget-Limit",
      };
      for (const name of GBIS_HEADERS) {
        const v = res.headers.get(name);
        if (v !== null) headers[name] = v;
      }
      return new Response(text, { status: res.status, headers });
    } catch {
      console.error(JSON.stringify({ message: "GBIS cache unavailable" }));
      return error(503, "GBIS cache unavailable");
    }
  }

  const target = resolve(path, url.searchParams);
  if (target instanceof Response) return target;

  try {
    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
    const { success } = await env.RATE_LIMITER.limit({ key: ip });
    if (!success) return error(429, "Too many requests", { "Retry-After": "60" });
  } catch {
    console.error(JSON.stringify({ message: "rate limiter unavailable" }));
    return error(503, "Rate limiter unavailable");
  }

  if (target.kma ? !env.KMA_AUTHKEY?.replace(/\s/g, "") : !env.DATA_GO_KR_KEY) {
    return error(503, "Service credential is not configured");
  }

  if (path === "/tago/location" && !TAGO_ROUTES.has(target.params.routeId)) {
    // TAGO IDs have not all been collected yet. Discover additional Osan IDs
    // only from the fixed city's cached route list.
    let allowed = false;
    for (let page = 1; page <= 3; page++) {
      const listTarget = tagoRoutes(new URLSearchParams({ pageNo: String(page), numOfRows: "500" }));
      if (listTarget instanceof Response) return listTarget;
      const list = await cached(url.origin, listTarget, env, ctx);
      const data: unknown = await list.clone().json();
      if (!isSuccess(data, list.status)) return list;
      const body = obj(obj(obj(data)?.response)?.body);
      const raw = obj(body?.items)?.item;
      const items = Array.isArray(raw) ? raw : raw ? [raw] : [];
      if (items.some((item) => String(obj(item)?.routeid ?? "") === target.params.routeId)) {
        allowed = true;
        break;
      }
      const total = Number(body?.totalCount ?? 0);
      if (!items.length || page * 500 >= total) break;
    }
    if (!allowed) return error(400, "routeId is not an allowed Osan route");
  }

  return cached(url.origin, target, env, ctx);
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    try {
      return await handle(request, env, ctx);
    } catch {
      console.error(JSON.stringify({ message: "unhandled worker error" }));
      return error(500, "Internal server error");
    }
  },
} satisfies ExportedHandler<Env>;
