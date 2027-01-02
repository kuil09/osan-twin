import { GBIS_ROUTES, GBIS_STOPS } from "./allowlist";
import { KMA_PATHS } from "./kma";
import { readingTarget } from "./public-readings";
export { PublicReadingCache } from "./public-readings";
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

const TAGO_CITY = "31140"; // 오산시 in TAGO (31240 is 화성시)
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

// The stored credential is currently URL-encoded, although it was expected to be
// decoded. Normalize exactly as the existing collector does, then encode once.
function decodedKey(env: Env): string {
  const raw = env.DATA_GO_KR_KEY;
  if (!raw) throw new Error("Missing credential");
  return /^(?:[^%]|%[0-9a-fA-F]{2})+$/.test(raw) ? decodeURIComponent(raw) : raw;
}

function variants(env: Env): string[] {
  const values = new Set<string>();
  const credentials: string[] = [];
  if (env.OSAN_RELAY_TOKEN) credentials.push(env.OSAN_RELAY_TOKEN);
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
  "/its/status",
  "/ops/status",
  "/hrfco/waterlevel",
  "/safekorea/sms",
]);

// Read only fixed aggregate rows. An unavailable family must not obscure
// a different provider. Do not forward any field that is not a counter,
// timestamp, or enumerated reason, even during a rolling deployment.
async function extraStatus(env: Env) {
  async function metric(source:()=>Promise<Response>, keys:Record<string,string>) {
    const result:Record<string,Record<string,number|string>|null> = {};
    for (const name of Object.values(keys)) result[name]=null;
    try {
      const res=await source();
      if (!res.ok) return result;
      const rows=await res.json<Record<string,Record<string,unknown>>>();
      for (const [key,name] of Object.entries(keys)) {
        const raw=rows?.[key];
        if (!raw || typeof raw!=="object" || Array.isArray(raw)) continue;
        const values:Record<string,number|string>={};
        for (const field of ["used","limit","allowed","attemptedAt","successAt","observedAt","retryAt","count"]) {
          const n=raw[field];
          if (typeof n==="number" && Number.isSafeInteger(n) && n>=0 && n<1e14) values[field]=n;
        }
        const reason=raw.reason;
        if (typeof reason==="string" && ["quota","denied","timeout","unavailable","incomplete"].includes(reason)) values.reason=reason;
        if (name === "water" && reason === "timeout" && typeof raw.timeoutAt === "string" &&
            ["period-headers","period-body","latest-headers","latest-body"].includes(raw.timeoutAt))
          values.timeoutAt = raw.timeoutAt;
        result[name]=values;
      }
    } catch { /* Fail just this group without exposing internal errors. */ }
    return result;
  }
  const read=(family:string,key:string)=>metric(()=>{
    const ns=env.PUBLIC_READINGS_CACHE;
    return ns.get(ns.idFromName("osan-"+family)).fetch("https://readings.internal/status?family="+family);
  },{[key]:key});
  const parts=await Promise.all([
    metric(()=>env.GBIS_CACHE.get(env.GBIS_CACHE.idFromName("gbis")).fetch("https://gbis-cache/status"),
      {arrival:"gbisArrival",location:"gbisLocation"}),
    metric(()=>env.TAGO_CACHE.get(env.TAGO_CACHE.idFromName("tago")).fetch("https://tago-cache/status"),
      {location:"tagoLocation",routes:"tagoRoutes"}),
    metric(()=>env.CAMERA_CACHE.get(env.CAMERA_CACHE.idFromName("osan-directory"),{locationHint:"apac"})
      .fetch("https://camera-cache/status"),{cameras:"cameras"}),
    metric(()=>env.HRFCO_CACHE.get(env.HRFCO_CACHE.idFromName("hrfco-1101645"),{locationHint:"apac"})
      .fetch("https://gauge.internal/status"),{water:"water"}),
    read("kma","weather"), read("air","air"), read("clinic","clinic"), read("pharmacy","pharmacy"),
  ]);
  return Response.json(Object.assign({},...parts),{headers:{"Cache-Control":"private, no-store"}});
}

async function publicReading(url: URL, env: Env, ctx: ExecutionContext, target: NonNullable<ReturnType<typeof readingTarget>>) {
  if (target.family === "kma" ? !env.KMA_AUTHKEY?.trim() : !env.DATA_GO_KR_KEY) {
    return error(503, "Service credential is not configured");
  }
  const ns = env.PUBLIC_READINGS_CACHE;
  if (!ns) return error(503, "Reading cache unavailable", { "Retry-After": "60" });
  // Canonical slot names merge implicit/explicit defaults even across edge
  // misses. Never reuse an edge entry across a new weather publication.
  const edge = typeof caches === "undefined" ? undefined : caches.default;
  const key = new Request(url.origin + "/__readings/v2/" + encodeURIComponent(target.slot) + "/" + (target.nextIssue ?? 0));
  try {
    const hit = await edge?.match(key);
    if (hit) {
      const left = Math.floor((Number(hit.headers.get("X-Cache-Expires")) - Date.now()) / 1000);
      if (left > 0) {
        const out = new Response(hit.body, hit);
        out.headers.set("X-Cache", "HIT");
        out.headers.set("Cache-Control", "public, max-age=" + left + ", must-revalidate");
        return out;
      }
      await hit.body?.cancel();
    }
  } catch { /* The durable budget still applies if the edge cache fails. */ }
  try {
    const stub = ns.get(ns.idFromName("osan-" + target.family));
    const res = await stub.fetch("https://reading-cache" + url.pathname + url.search);
    if (!res.ok) {
      await res.body?.cancel();
      return error(503, "Reading unavailable", {
        "Retry-After": res.headers.get("Retry-After") || "60", "X-Cache": "BYPASS",
      });
    }
    const text = await res.text();
    if (variants(env).some(k => text.includes(k))) return error(503, "Reading unavailable");
    const out = new Response(text, { headers: {
      "Content-Type": "application/json; charset=utf-8", "X-Content-Type-Options": "nosniff",
      "Cache-Control": res.headers.get("Cache-Control") ?? "no-store",
      "X-Cache-Expires": res.headers.get("X-Cache-Expires") ?? "0",
      ...(res.headers.has("X-Fetched-At") ? { "X-Fetched-At": res.headers.get("X-Fetched-At")! } : {}),
      "X-Cache": res.headers.get("X-Cache") ?? "MISS", ...CORS,
    } });
    if (edge && Number(out.headers.get("X-Cache-Expires")) > Date.now()) {
      ctx.waitUntil(edge.put(key, out.clone()).catch(() => {}));
    }
    return out;
  } catch {
    return error(503, "Reading cache unavailable", { "Retry-After": "60" });
  }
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

// Authorize before touching the limiter, shared caches and provider budgets.
// Never accept a URL parameter, cookie, CORS origin or forwarded host as proof.
function authorize(request: Request, env: Env) {
  const secret = env.OSAN_RELAY_TOKEN;
  if (!secret || !/^[0-9a-f]{64}$/.test(secret)) return error(503, "Relay unavailable");
  const bearer = request.headers.get("Authorization");
  const encode = new TextEncoder();
  if (!bearer || !/^Bearer [0-9a-f]{64}$/.test(bearer) ||
      !crypto.subtle.timingSafeEqual(encode.encode(secret), encode.encode(bearer.slice(7)))) {
    return error(403, "Forbidden");
  }
}

async function handle(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (!PATHS.has(path)) return error(404, "Not found");

  if (request.method === "OPTIONS") {
    return new Response(null, { status: 204, headers: CORS });
  }
  if (request.method !== "GET") return error(404, "Not found");

  if (path !== "/health") {
    const denied = authorize(request, env);
    if (denied) return denied;
  }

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

  if (path === "/its/traffic" || path === "/its/events" || path === "/its/cameras" || path === "/its/status" || path === "/ops/status") {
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
    if (path === "/ops/status") return extraStatus(env);
    if (path === "/its/status") {
      const entries = await Promise.all((["traffic", "events"] as const).map(async service => {
        const stub = env.ITS_CACHE.get(env.ITS_CACHE.idFromName("its-" + service));
        const res = await stub.fetch("https://its-cache/status?service=" + service);
        if (!res.ok) return [service,null];
        return [service,await res.json()];
      }));
      return Response.json(Object.fromEntries(entries),{headers:{"Cache-Control":"private, no-store"}});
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
        ...(res.status === 503 ? { "Retry-After": res.headers.get("Retry-After") || "60" } : {}),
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
    const service = path === "/gbis/location" ? "location" : "arrival";
    const param = service === "location" ? "routeId" : "stationId";
    const id = url.searchParams.get(param) ?? "";
    if (checkParams(url.searchParams, [param]) || !(service === "location" ? GBIS_ROUTES : GBIS_STOPS).has(id)) {
      return error(400, "Invalid Osan bus ID");
    }
    try {
      const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
      const { success } = await env.RATE_LIMITER.limit({ key: ip });
      if (!success) return error(429, "Too many requests", { "Retry-After": "60" });
    } catch {
      console.error(JSON.stringify({ message: "rate limiter unavailable" }));
      return error(503, "Rate limiter unavailable");
    }
    if (!env.DATA_GO_KR_KEY) return error(503, "Service credential is not configured");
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

  const target = readingTarget(url, Date.now());
  if (!target) return error(400, "Invalid Osan reading parameters");
  try {
    const ip = request.headers.get("CF-Connecting-IP") ?? "unknown";
    const { success } = await env.RATE_LIMITER.limit({ key: ip });
    if (!success) return error(429, "Too many requests", { "Retry-After": "60" });
  } catch {
    console.error(JSON.stringify({ message: "rate limiter unavailable" }));
    return error(503, "Rate limiter unavailable");
  }

  return publicReading(url, env, ctx, target);
}

export default {
  async fetch(request, env, ctx): Promise<Response> {
    try {
      const response = await handle(request, env, ctx);
      if (new URL(request.url).pathname === "/health") return response;
      // Internal shared caches use token-free keys, only after authorization.
      // A downstream shared cache must never replay an authenticated response.
      const headers = new Headers(response.headers);
      const ttl = headers.get("Cache-Control")?.match(/(?:^|,\s*)max-age=(\d+)/);
      headers.set("Cache-Control", ttl ? `private, max-age=${ttl[1]}, must-revalidate` : "no-store");
      headers.set("Vary", "Authorization");
      for (const name of Object.keys(CORS)) headers.delete(name);
      return new Response(response.body, {status: response.status, headers});
    } catch {
      console.error(JSON.stringify({ message: "unhandled worker error" }));
      return error(500, "Internal server error");
    }
  },
} satisfies ExportedHandler<Env>;
