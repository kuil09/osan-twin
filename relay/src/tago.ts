// TAGO (국토교통부 버스위치정보 / 버스노선정보) shared cache and daily budget.
//
// Verified quota: 10,000 calls per day per TAGO operation (free). The service
// paths changed: /1613000/BusLcInfo/GetRouteAcctoBusLcList and
// /1613000/BusRouteInfo/GetRouteNoList. The old *InqireService paths return code 30.
// One Durable Object keeps the shared copy of every route response and the
// daily upstream-call counters, and decides when an upstream call is allowed.

import { TAGO_ROUTE_CITY } from "./tago-routes";
import { busBudgetMetric } from "./gbis.ts";
import { readBounded, retryDeadline } from "./relay-guard.ts";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const KST = 9 * HOUR;
const DAY = 24 * HOUR;

export const TAGO_DAILY_QUOTA = 10000;
const LOCATION_BUDGET = 8500; // hard relay ceiling per KST day for GetRouteAcctoBusLcList
const ROUTES_BUDGET = 40; // hard ceiling per KST day for GetRouteNoList (static data)
const LOCATION_BURST = 500; // calls available at 00:00 KST
const ROUTES_BURST = 10;
const LOCATION_MIN_TTL = 30 * 1000;
const ROUTES_TTL = 12 * HOUR;
const NIGHT_TTL_FACTOR = 3; // 00:00-04:59 KST
const ACTIVE_WINDOW = 30 * MINUTE;
const ERROR_BACKOFF_BASE = 1 * MINUTE;
const ERROR_BACKOFF_MAX = 15 * MINUTE;
const QUOTA_BACKOFF = 30 * MINUTE;
// The app waits 12s for the complete batch, including time in the queue.
const REQUEST_WINDOW = 10_000;
const MAX_BODY = 2 * 1024 * 1024;
export const TAGO_OSAN_CITY = "31140";
export const TAGO_BATCH_MAX = 10;

export type TagoService = "location" | "routes";

type Entry = { body: string; fetchedAt: number; empty: boolean };
type KeyState = { lastRequestedAt: number; lastAttemptAt?: number; failures: number; nextAttemptAt: number };
type Budget = { day: string; calls: number; blockedUntil: number; lastQuotaErrorAt?: number };
type ServiceState = { budget: Budget; keys: Record<string, KeyState> };

export type TagoReply = { status: number; body: string; headers: Record<string, string> };

function kstDay(now: number): string {
  return new Date(now + KST).toISOString().slice(0, 10);
}
function kstDayStart(now: number): number {
  return Math.floor((now + KST) / DAY) * DAY - KST;
}
function isNight(now: number): boolean {
  return new Date(now + KST).getUTCHours() < 5;
}
function budgetOf(service: TagoService): number {
  return service === "location" ? LOCATION_BUDGET : ROUTES_BUDGET;
}
export function tagoAllowance(service: TagoService, now: number): number {
  const budget = budgetOf(service);
  const burst = service === "location" ? LOCATION_BURST : ROUTES_BURST;
  const elapsed = now - kstDayStart(now);
  return Math.min(budget, burst + Math.floor((budget * elapsed) / DAY));
}
export function tagoRefreshTtl(service: TagoService, activeKeys: number, now: number): number {
  if (service === "routes") return ROUTES_TTL;
  const spread = Math.ceil((DAY * Math.max(1, activeKeys)) / LOCATION_BUDGET);
  let ttl = Math.max(LOCATION_MIN_TTL, spread);
  if (isNight(now)) ttl *= NIGHT_TTL_FACTOR;
  return ttl;
}

function obj(v: unknown): Record<string, unknown> | undefined {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
}

function resultCode(data: unknown): string {
  const root = obj(data);
  if (!root) return "";
  const gateway = obj(obj(root.OpenAPI_ServiceResponse)?.cmmMsgHeader);
  if (gateway) return String(gateway.returnReasonCode ?? "");
  const response = obj(root.response) ?? root;
  const header = obj(response.msgHeader) ?? obj(response.header);
  return header ? String(header.resultCode ?? "") : "";
}

// TAGO accepts the URL-encoded key. decode then encode once gives that form.
function encodedKey(env: Env): string {
  const raw = env.DATA_GO_KR_KEY;
  if (!raw) throw new Error("Missing credential");
  const dec = /^(?:[^%]|%[0-9a-fA-F]{2})+$/.test(raw) ? decodeURIComponent(raw) : raw;
  return encodeURIComponent(dec);
}

function redact(s: string, env: Env): string {
  let out = s;
  const raw = env.DATA_GO_KR_KEY;
  if (raw) {
    let dec = raw;
    try { dec = decodeURIComponent(raw); } catch { /* keep raw */ }
    for (const k of new Set([raw, dec, encodeURIComponent(dec)])) {
      if (k) out = out.split(k).join("[REDACTED]");
    }
  }
  return out.replace(/(serviceKey=)[^&\s"'<>]+/gi, "$1[REDACTED]");
}

type UpstreamOutcome =
  | { kind: "ok"; body: string; empty: boolean }
  | { kind: "quota"; retryAt?: number }
  | { kind: "error"; detail: string };

async function fetchTago(service: TagoService, id: string, env: Env, remaining: number): Promise<UpstreamOutcome> {
  let key: string;
  try {
    key = encodedKey(env);
  } catch {
    return { kind: "error", detail: "credential missing" };
  }
  let url: string;
  if (service === "location") {
    const city = TAGO_ROUTE_CITY.get(id);
    if (!city) return { kind: "error", detail: "route not mapped" };
    url = "https://apis.data.go.kr/1613000/BusLcInfo/GetRouteAcctoBusLcList?serviceKey=" + key +
      "&cityCode=" + city + "&routeId=" + encodeURIComponent(id) + "&pageNo=1&numOfRows=500&_type=json";
  } else {
    const [page, rows] = id.split(":");
    url = "https://apis.data.go.kr/1613000/BusRouteInfo/GetRouteNoList?serviceKey=" + key +
      "&cityCode=" + TAGO_OSAN_CITY + "&pageNo=" + page + "&numOfRows=" + rows + "&_type=json";
  }
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "manual",
      headers: { "User-Agent": "osan-digital-twin/2.0", Accept: "application/json" },
      signal: AbortSignal.timeout(remaining),
    });
    if ([401, 403, 429].includes(res.status) || (res.status === 503 && res.headers.has("Retry-After"))) {
      await res.body?.cancel().catch(() => {});
      return { kind: "quota", retryAt: retryDeadline(res.headers.get("Retry-After"), Date.now(),
        res.status === 503 ? ERROR_BACKOFF_BASE : QUOTA_BACKOFF) };
    }
    const text = redact(await readBounded(res, MAX_BODY), env);
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      const m = /<(?:returnReasonCode|resultCode)>\s*(\d+)\s*</.exec(text);
      const code = m && m[1].length <= 3 ? m[1] : "";
      if (code === "22") return { kind: "quota" };
      return { kind: "error", detail: "non-JSON upstream response HTTP " + res.status + (code ? " code " + code : "") };
    }
    const raw = resultCode(data);
    const code = /^\d{1,3}$/.test(raw) ? raw : "";
    if (code === "22") return { kind: "quota" };
    if (res.ok && ["0", "00", "3", "03"].includes(code)) {
      const body = obj(obj(obj(data)?.response)?.body);
      const items = obj(body?.items)?.item;
      const empty = code === "3" || code === "03" || items === undefined || items === null ||
        (Array.isArray(items) && items.length === 0);
      return { kind: "ok", body: JSON.stringify(data), empty };
    }
    return { kind: "error", detail: "upstream HTTP " + res.status + (code ? " code " + code : "") };
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return { kind: "error", detail: timeout ? "upstream timeout" : "upstream connection failed" };
  }
}

type ItemResult = {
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

export class TagoCache {
  private state: DurableObjectState;
  private env: Env;
  private chain: Record<TagoService, Promise<unknown>> = { location: Promise.resolve(), routes: Promise.resolve() };

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.href === "https://tago-cache/status") {
      const headers = { "Cache-Control": "private, no-store" };
      try {
        const [location, routes] = await Promise.all([
          this.state.storage.get<ServiceState>("svc:location"),
          this.state.storage.get<ServiceState>("svc:routes"),
        ]);
        const now = Date.now();
        return Response.json({
          location: busBudgetMetric(location, now, LOCATION_BUDGET, tagoAllowance("location", now), LOCATION_BURST),
          routes: busBudgetMetric(routes, now, ROUTES_BUDGET, tagoAllowance("routes", now), ROUTES_BURST),
        }, { headers });
      } catch { return new Response(null, { status: 503, headers }); }
    }
    const service = url.searchParams.get("service") as TagoService;
    const ids = (url.searchParams.get("ids") ?? "").split(",").filter(Boolean);
    const valid = service === "location"
      ? ids.length > 0 && ids.length <= TAGO_BATCH_MAX && ids.every((id) => TAGO_ROUTE_CITY.has(id))
      : service === "routes" && ids.length === 1 && /^[1-9]\d{0,3}:[1-9]\d{0,2}$/.test(ids[0])
        && Number(ids[0].split(":")[1]) <= 500;
    if (url.pathname !== "/" || !valid || request.method !== "GET" || url.searchParams.size !== 2) return Response.json({ error: "bad tago cache request" }, { status: 400 });
    const deadline = Date.now() + REQUEST_WINDOW;
    const run = this.chain[service].then(() => this.getMany(service, ids, deadline));
    this.chain[service] = run.catch(() => undefined);
    return run;
  }

  private async getMany(service: TagoService, ids: string[], deadline: number): Promise<Response> {
    const now = Date.now();
    const day = kstDay(now);
    const stateKey = "svc:" + service;
    const st: ServiceState = (await this.state.storage.get<ServiceState>(stateKey)) ?? {
      budget: { day, calls: 0, blockedUntil: 0 },
      keys: {},
    };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(st.budget.day) || st.budget.day > day ||
        !Number.isSafeInteger(st.budget.calls) || st.budget.calls < 0 || !Number.isFinite(st.budget.blockedUntil)) {
      throw Error("Invalid TAGO budget");
    }
    const rollDay = (t: number) => {
      const current = kstDay(t);
      if (st.budget.day < current) st.budget = { day: current, calls: 0, blockedUntil: st.budget.blockedUntil };
    };
    rollDay(now);

    const wanted = new Set(ids);
    for (const [k, v] of Object.entries(st.keys)) {
      // Pagination has millions of valid combinations. Only retain page keys
      // that actually spent budget recently, never denied requests or hits.
      if (service === "routes" ? !v.lastAttemptAt || now - v.lastAttemptAt > ACTIVE_WINDOW
        : now - v.lastRequestedAt > ACTIVE_WINDOW && !wanted.has(k)) delete st.keys[k];
    }
    const touch = service === "location" && ids.some(id =>
      !st.keys[id] || now - st.keys[id].lastRequestedAt >= 15_000);
    for (const id of service === "location" ? ids : []) {
      const ks = st.keys[id] ?? { lastRequestedAt: now, failures: 0, nextAttemptAt: 0 };
      ks.lastRequestedAt = now;
      st.keys[id] = ks;
    }
    const active = Object.keys(st.keys).length;
    const ttl = tagoRefreshTtl(service, active, now);
    const budget = budgetOf(service);

    const results: ItemResult[] = [];
    let upstreamCalls = 0;
    for (const id of [...new Set(ids)]) {
      const ks = st.keys[id] ?? { lastRequestedAt: now, failures: 0, nextAttemptAt: 0 };
      const entryKey = "e:" + service + ":" + id;
      let entry = await this.state.storage.get<Entry>(entryKey);
      const age = entry ? now - entry.fetchedAt : Infinity;
      let cacheState = "HIT";
      let reason = "";
      if (!entry || age >= ttl) {
        const t = Date.now();
        rollDay(t);
        if (t < st.budget.blockedUntil) reason = "quota-backoff";
        else if (t < ks.nextAttemptAt) reason = "error-backoff";
        else if (st.budget.calls >= budget) reason = "daily-budget";
        else if (st.budget.calls >= tagoAllowance(service, t)) reason = "paced";
        else if (t >= deadline) reason = "busy";
        else {
          st.budget.calls += 1;
          ks.lastAttemptAt = t;
          ks.nextAttemptAt = t + ERROR_BACKOFF_BASE;
          st.keys[id] = ks;
          await this.state.storage.put(stateKey, st);
          const remaining = deadline - Date.now();
          const outcome = remaining > 0 ? await fetchTago(service, id, this.env, remaining) : null;
          if (outcome) upstreamCalls += 1;
          if (!outcome) {
            // The queue or the durable reservation used our remaining time.
            // Nothing was sent, so do not charge a call or back off the route.
            st.budget.calls--;
            delete st.keys[id];
            await this.state.storage.put(stateKey, st);
            reason = "busy";
          } else if (outcome.kind === "ok") {
            entry = { body: outcome.body, fetchedAt: Date.now(), empty: outcome.empty };
            ks.failures = 0;
            ks.nextAttemptAt = 0;
            await this.state.storage.put(entryKey, entry);
            cacheState = age === Infinity ? "MISS" : "REFRESH";
          } else if (outcome.kind === "quota") {
            const until = outcome.retryAt ?? Math.min(kstDayStart(t) + DAY, Date.now() + QUOTA_BACKOFF);
            st.budget.blockedUntil = Math.max(st.budget.blockedUntil, until);
            st.budget.lastQuotaErrorAt = Date.now();
            ks.nextAttemptAt = 0;
            reason = outcome.retryAt ? "quota-backoff" : "upstream-code-22";
            // Persist the hold before another cache read or an interrupted batch.
            await this.state.storage.put(stateKey, st);
          } else {
            ks.failures += 1;
            ks.nextAttemptAt = Date.now() + Math.min(ERROR_BACKOFF_BASE * 2 ** (ks.failures - 1), ERROR_BACKOFF_MAX);
            reason = outcome.detail;
            console.error(JSON.stringify({ message: "TAGO upstream error", service, detail: outcome.detail }));
          }
        }
        if (entry && cacheState === "HIT") cacheState = "STALE";
      }
      if (!entry) {
        results.push({ id, status: 503, cache: "MISS", reason: reason || "not fetched" });
        continue;
      }
      const ageNow = Math.max(0, Date.now() - entry.fetchedAt);
      const stale = cacheState === "STALE" || ageNow >= ttl;
      results.push({
        id,
        status: 200,
        cache: stale ? "STALE" : cacheState,
        fetchedAt: entry.fetchedAt,
        age: Math.round(ageNow / 1000),
        stale,
        empty: entry.empty,
        reason: stale && reason ? reason : undefined,
        body: entry.body,
      });
    }
    if (upstreamCalls || (touch && results.every(result => result.cache === "HIT"))) {
      await this.state.storage.put(stateKey, st);
    }

    return Response.json({
      service,
      ttlSeconds: Math.round(ttl / 1000),
      activeKeys: Object.keys(st.keys).length,
      budgetUsed: st.budget.calls,
      budgetLimit: budget,
      upstreamCalls,
      results,
    });
  }
}
