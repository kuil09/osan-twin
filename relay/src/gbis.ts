// GBIS (경기도 버스위치정보 / 버스도착정보) shared cache and daily budget.
//
// Both GBIS APIs allow 1,000 calls per day on a development account (data.go.kr,
// reset at midnight KST). The Cache API is per data center, so one Durable Object
// keeps the shared copy of every route/stop response and the daily upstream-call
// counters, and decides when an upstream call is allowed.

import { GBIS_ROUTES, GBIS_STOPS } from "./allowlist.ts";
import { StorageQueue, readBounded, retryDeadline } from "./relay-guard.ts";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const KST = 9 * HOUR;
const DAY = 24 * HOUR;

export const GBIS_DAILY_QUOTA = 1000; // data.go.kr development account, per API, per day
const DAILY_BUDGET = 850; // relay ceiling; leaves room for direct calls with the same key
const BURST = 150; // calls available at 00:00 KST (one full 137-route sweep + margin)
const LOCATION_MIN_TTL = 2 * MINUTE;
const ARRIVAL_MIN_TTL = 1 * MINUTE;
const NIGHT_TTL_FACTOR = 3; // 00:00-04:59 KST
const ACTIVE_WINDOW = 30 * MINUTE;
const ARRIVAL_WINDOW = 2 * MINUTE;
const ARRIVAL_RESERVE = 45;
const ERROR_BACKOFF_BASE = 1 * MINUTE;
const ERROR_BACKOFF_MAX = 15 * MINUTE;
const QUOTA_BACKOFF = 30 * MINUTE;
const UPSTREAM_TIMEOUT = 7500; // The application waits ten seconds for this relay.
const MAX_IN_FLIGHT = 3; // Per operation. One slow stop cannot pin a route or a cached hit.
const MAX_BODY = 2 * 1024 * 1024;

export type GbisService = "location" | "arrival";

type Entry = {
  body: string;
  fetchedAt: number;
  empty: boolean;
};

type KeyState = {
  lastRequestedAt: number;
  lastAttemptAt?: number;
  failures: number;
  nextAttemptAt: number;
};

type Budget = {
  day: string;
  calls: number;
  blockedUntil: number; // service-wide quota or authorization backoff
  lastQuotaErrorAt?: number;
};

type ServiceState = {
  budget: Budget;
  keys: Record<string, KeyState>;
};

export type GbisReply = {
  status: number;
  body: string;
  headers: Record<string, string>;
};

export function kstDay(now: number): string {
  return new Date(now + KST).toISOString().slice(0, 10);
}

export function kstDayStart(now: number): number {
  return Math.floor((now + KST) / DAY) * DAY - KST;
}

export function isNight(now: number): boolean {
  return new Date(now + KST).getUTCHours() < 5;
}

// Calls allowed so far today: BURST at midnight, growing linearly to DAILY_BUDGET at midnight.
export function allowance(now: number): number {
  const elapsed = now - kstDayStart(now);
  return Math.min(DAILY_BUDGET, BURST + Math.floor((DAILY_BUDGET * elapsed) / DAY));
}

// GBIS and TAGO have the same service-wide budget shape. Never inspect the
// per-stop/route keys or derive provider timestamps from these counters.
export function busBudgetMetric(row: Pick<ServiceState, "budget"> | undefined, now: number,
  limit: number, allowed: number, burst: number) {
  const today = kstDay(now);
  const budget = row === undefined ? { day: today, calls: 0, blockedUntil: 0 } : row?.budget;
  if (!budget || !/^\d{4}-\d{2}-\d{2}$/.test(budget.day) || budget.day > today ||
      !Number.isSafeInteger(budget.calls) || budget.calls < 0 || !Number.isSafeInteger(budget.blockedUntil)) {
    return null;
  }
  const used = budget.day === today ? budget.calls : 0;
  const next = used >= limit ? kstDayStart(now) + DAY
    : used >= allowed ? kstDayStart(now) + Math.ceil((used + 1 - burst) * DAY / limit) : 0;
  // An HTTP hold can cross midnight. The record does not distinguish a
  // provider quota from a credential denial, so do not guess which it was.
  const retryAt = Math.max(next, budget.blockedUntil);
  return { used, limit, allowed, retryAt: retryAt > now ? retryAt : null,
    reason: next > now ? "quota" : budget.blockedUntil > now ? "unavailable" : null };
}

// Per-key refresh interval: spread the daily budget over the keys requested recently.
export function refreshTtl(service: GbisService, activeKeys: number, now: number): number {
  const base = service === "location" ? LOCATION_MIN_TTL : ARRIVAL_MIN_TTL;
  const spread = Math.ceil((DAY * Math.max(1, activeKeys)) / DAILY_BUDGET);
  let ttl = Math.max(base, spread);
  if (isNight(now)) ttl *= NIGHT_TTL_FACTOR;
  return ttl;
}

function obj(v: unknown): Record<string, unknown> | undefined {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : undefined;
}

export function resultCode(data: unknown): string {
  const root = obj(data);
  if (!root) return "";
  const gateway = obj(obj(root.OpenAPI_ServiceResponse)?.cmmMsgHeader);
  if (gateway) return String(gateway.returnReasonCode ?? "");
  const response = obj(root.response) ?? root;
  const header = obj(response.msgHeader) ?? obj(response.header);
  return header ? String(header.resultCode ?? "") : "";
}

function decodedKey(env: Env): string {
  const raw = env.DATA_GO_KR_KEY;
  if (!raw) throw new Error("Missing credential");
  return /^(?:[^%]|%[0-9a-fA-F]{2})+$/.test(raw) ? decodeURIComponent(raw) : raw;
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

async function fetchGbis(service: GbisService, id: string, env: Env): Promise<UpstreamOutcome> {
  const path = service === "location"
    ? "/6410000/buslocationservice/v2/getBusLocationListv2"
    : "/6410000/busarrivalservice/v2/getBusArrivalListv2";
  const idParam = service === "location" ? "routeId" : "stationId";
  let key: string;
  try {
    key = decodedKey(env);
  } catch {
    return { kind: "error", detail: "credential missing" };
  }
  const url = "https://apis.data.go.kr" + path + "?serviceKey=" + encodeURIComponent(key) +
    "&" + idParam + "=" + encodeURIComponent(id) + "&format=json";
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "manual",
      headers: { "User-Agent": "osan-digital-twin/2.0", Accept: "application/json" },
      signal: AbortSignal.timeout(UPSTREAM_TIMEOUT),
    });
    if ([401, 403, 429].includes(res.status)) {
      await res.body?.cancel().catch(() => {});
      return { kind: "quota", retryAt: retryDeadline(res.headers.get("Retry-After"), Date.now(), QUOTA_BACKOFF) };
    }
    const text = redact(await readBounded(res, MAX_BODY), env);
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      // XML error bodies (gateway errors) are not passed through; classify by code if present.
      const m = /<(?:returnReasonCode|resultCode)>\s*(\d+)\s*</.exec(text);
      const code = m && m[1].length <= 3 ? m[1] : "";
      if (code === "22") return { kind: "quota" };
      return { kind: "error", detail: "non-JSON upstream response HTTP " + res.status + (code ? " code " + code : "") };
    }
    const raw = resultCode(data);
    const code = /^\d{1,3}$/.test(raw) ? raw : "";
    if (code === "22") return { kind: "quota" };
    if (res.ok && ["0", "00", "4", "04"].includes(code)) {
      const body = obj(obj(data)?.response)?.msgBody;
      const list = obj(body)?.[service === "location" ? "busLocationList" : "busArrivalList"];
      const empty = code === "4" || code === "04" || list === undefined || list === null ||
        (Array.isArray(list) && list.length === 0);
      // Keep the response shape and source timestamp, never relay gateway diagnostics.
      const name = service === "location" ? "busLocationList" : "busArrivalList";
      const time = obj(obj(obj(data)?.response)?.msgHeader)?.queryTime ?? obj(body)?.queryTime;
      const queryTime = typeof time === "string" && /^[\d:. T+Z/-]{8,40}$/.test(time) ? time : undefined;
      const payload = { response: { msgHeader: { resultCode: code, queryTime }, msgBody: { [name]: empty ? [] : list } } };
      return { kind: "ok", body: redact(JSON.stringify(payload), env), empty };
    }
    return { kind: "error", detail: "upstream HTTP " + res.status + (code ? " code " + code : "") };
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return { kind: "error", detail: timeout ? "upstream timeout" : "upstream connection failed" };
  }
}

type GbisSlot = {
  service: GbisService;
  id: string;
  entry?: Entry;
  ttl: number;
  active: number;
  initial: boolean;
};

type Plan = { result: GbisReply } | { slot: GbisSlot; at: number };

export class GbisCache {
  private state: DurableObjectState;
  private env: Env;
  private queue = new StorageQueue();
  private jobs = new Map<string, Promise<GbisReply>>();
  private running = { arrival: 0, location: 0 };

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.href === "https://gbis-cache/status") {
      const headers = { "Cache-Control": "private, no-store" };
      try {
        const [arrival, location] = await Promise.all([
          this.state.storage.get<ServiceState>("svc:arrival"),
          this.state.storage.get<ServiceState>("svc:location"),
        ]);
        const now = Date.now();
        const metric = (row?: ServiceState) => busBudgetMetric(row, now, DAILY_BUDGET, allowance(now), BURST);
        return Response.json({ arrival: metric(arrival), location: metric(location) }, { headers });
      } catch { return new Response(null, { status: 503, headers }); }
    }
    const q = url.searchParams;
    const service = q.get("service");
    const id = q.get("id") ?? "";
    if (url.pathname !== "/" || request.method !== "GET" || q.size !== 2 || (service !== "location" && service !== "arrival") ||
        !(service === "location" ? GBIS_ROUTES : GBIS_STOPS).has(id)) {
      return Response.json({ error: "bad gbis cache request" }, { status: 400 });
    }
    const key = service + ":" + id;
    const existing = this.jobs.get(key);
    const job = existing ?? this.get(service, id).finally(() => this.jobs.delete(key));
    if (!existing) this.jobs.set(key, job);
    const reply = await job;
    const headers = { ...reply.headers };
    if (existing) {
      headers["X-GBIS-Upstream-Called"] = "0";
      if (reply.status === 200 && headers["X-Stale"] === "0") headers["X-Cache"] = "HIT";
    }
    return new Response(reply.body, { status: reply.status, headers });
  }

  private async serviceState(service: GbisService, now: number): Promise<ServiceState> {
    const day = kstDay(now);
    const st = await this.state.storage.get<ServiceState>("svc:" + service) ?? {
      budget: { day, calls: 0, blockedUntil: 0 }, keys: {},
    };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(st.budget.day) || st.budget.day > day ||
        !Number.isSafeInteger(st.budget.calls) || st.budget.calls < 0 || !Number.isFinite(st.budget.blockedUntil)) {
      throw Error("Invalid GBIS budget");
    }
    if (st.budget.day !== day) {
      // HTTP Retry-After may legitimately extend into tomorrow. Code 22
      // is already capped at the midnight that ends its own quota day.
      st.budget = { day, calls: 0, blockedUntil: Math.max(0, st.budget.blockedUntil) };
    }
    return st;
  }

  private async reserve(service: GbisService, id: string): Promise<Plan> {
    const now = Date.now();
    const st = await this.serviceState(service, now);
    const windowMs = service === "arrival" ? ARRIVAL_WINDOW : ACTIVE_WINDOW;
    for (const [k, v] of Object.entries(st.keys)) {
      if (now - v.lastRequestedAt > windowMs && k !== id && now >= v.nextAttemptAt) delete st.keys[k];
    }
    const touch = !st.keys[id] || now - st.keys[id].lastRequestedAt >= 15_000;
    const ks = st.keys[id] ?? { lastRequestedAt: now, failures: 0, nextAttemptAt: 0 };
    ks.lastRequestedAt = now;
    st.keys[id] = ks;
    const active = Object.keys(st.keys).length;
    const entry = await this.state.storage.get<Entry>("e:" + service + ":" + id);
    const spare = allowance(now) - st.budget.calls;
    const ttl = service === "arrival" && spare > ARRIVAL_RESERVE
      ? 90_000 : refreshTtl(service, active, now);
    const slot = { service, id, entry, active, ttl, initial: !entry };
    let reason = "";
    if (!entry || now - entry.fetchedAt >= ttl) {
      if (now < st.budget.blockedUntil) reason = "quota-backoff";
      else if (now < ks.nextAttemptAt) reason = "error-backoff";
      else if (st.budget.calls >= DAILY_BUDGET) reason = "daily-budget";
      else if (spare <= 0) reason = "paced";
      else if (this.running[service] >= MAX_IN_FLIGHT) reason = "busy";
      else {
        st.budget.calls++;
        ks.lastAttemptAt = now;
        // An interrupted attempt is charged and cannot immediately be replayed.
        ks.nextAttemptAt = now + ERROR_BACKOFF_BASE;
        await this.state.storage.put("svc:" + service, st);
        this.running[service]++;
        return { slot, at: now };
      }
    }
    // Only successful cache hits contribute a periodic activity touch.
    // Reservations and their outcomes above/below always persist immediately.
    if (!reason && touch) await this.state.storage.put("svc:" + service, st);
    return { result: this.reply(slot, st.budget, reason, false) };
  }

  private async get(service: GbisService, id: string): Promise<GbisReply> {
    const plan = await this.queue.run(() => this.reserve(service, id));
    if ("result" in plan) return plan.result;
    try {
      // Network calls for distinct IDs may overlap. Read the latest state
      // again inside the queue so an earlier response cannot roll back other
      // reservations, a 429 hold, or a KST day change.
      const outcome = await fetchGbis(service, id, this.env);
      return await this.queue.run(async () => {
        const now = Date.now();
        const st = await this.serviceState(service, now);
        const ks = st.keys[id];
        if (!ks || ks.lastAttemptAt !== plan.at) throw Error("Lost GBIS reservation");
        let reason = "";
        if (outcome.kind === "ok") {
          plan.slot.entry = { body: outcome.body, fetchedAt: now, empty: outcome.empty };
          ks.failures = 0;
          ks.nextAttemptAt = 0;
          await this.state.storage.put("e:" + service + ":" + id, plan.slot.entry);
        } else if (outcome.kind === "quota") {
          const until = outcome.retryAt ?? Math.min(kstDayStart(plan.at) + DAY, now + QUOTA_BACKOFF);
          st.budget.blockedUntil = Math.max(st.budget.blockedUntil, until);
          st.budget.lastQuotaErrorAt = now;
          ks.nextAttemptAt = 0;
          reason = outcome.retryAt ? "quota-backoff" : "upstream-code-22";
        } else {
          ks.failures++;
          ks.nextAttemptAt = now + Math.min(ERROR_BACKOFF_BASE * 2 ** (ks.failures - 1), ERROR_BACKOFF_MAX);
          reason = outcome.detail;
        }
        await this.state.storage.put("svc:" + service, st);
        return this.reply(plan.slot, st.budget, reason, true);
      });
    } finally {
      this.running[service]--;
    }
  }

  private reply(slot: GbisSlot, budget: Budget, reason: string, called: boolean): GbisReply {
    const { entry, ttl, active } = slot;
    const now = Date.now();
    const headers: Record<string, string> = {
      "X-GBIS-Upstream-Called": called ? "1" : "0",
      "X-GBIS-Refresh-Seconds": String(Math.round(ttl / 1000)),
      "X-GBIS-Active-Keys": String(active),
      "X-GBIS-Budget-Used": String(budget.calls),
      "X-GBIS-Budget-Limit": String(DAILY_BUDGET),
    };
    if (reason) {
      const retry = reason === "busy" ? 30 : Math.max(ttl / 1000, (budget.blockedUntil - now) / 1000);
      headers["Retry-After"] = String(Math.max(30, Math.min(600, Math.ceil(retry))));
    }
    if (!entry) {
      return {
        status: 503,
        body: JSON.stringify({ error: "GBIS data is not available yet", reason: reason || "not fetched" }),
        headers: { ...headers, "X-Cache": "MISS" },
      };
    }

    const age = Math.max(0, now - entry.fetchedAt);
    const stale = !!reason || age >= ttl;
    headers["X-Fetched-At"] = new Date(entry.fetchedAt).toISOString();
    headers["X-Age"] = String(Math.round(age / 1000));
    headers["X-Stale"] = stale ? "1" : "0";
    headers["X-Cache"] = stale ? "STALE" : !called ? "HIT" : slot.initial ? "MISS" : "REFRESH";
    if (reason) headers["X-Stale-Reason"] = reason;
    headers["X-Empty"] = entry.empty ? "1" : "0";
    return { status: 200, body: entry.body, headers };
  }
}
