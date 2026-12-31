// GBIS (경기도 버스위치정보 / 버스도착정보) shared cache and daily budget.
//
// Both GBIS APIs allow 1,000 calls per day on a development account (data.go.kr,
// reset at midnight KST). The Cache API is per data center, so one Durable Object
// keeps the shared copy of every route/stop response and the daily upstream-call
// counters, and decides when an upstream call is allowed.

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
const UPSTREAM_TIMEOUT = 15000;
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
  blockedUntil: number; // after upstream code 22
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
  | { kind: "quota"; detail: string }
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
    const text = redact((await res.text()).slice(0, MAX_BODY), env).replace(/^\uFEFF/, "").trim();
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      // XML error bodies (gateway errors) are not passed through; classify by code if present.
      const m = /<(?:returnReasonCode|resultCode)>\s*(\d+)\s*</.exec(text);
      const code = m ? m[1] : "";
      if (code === "22") return { kind: "quota", detail: "code 22" };
      return { kind: "error", detail: "non-JSON upstream response HTTP " + res.status + (code ? " code " + code : "") };
    }
    const code = resultCode(data);
    if (code === "22") return { kind: "quota", detail: "code 22" };
    if (res.ok && ["0", "00", "4", "04"].includes(code)) {
      const body = obj(obj(data)?.response)?.msgBody;
      const list = obj(body)?.[service === "location" ? "busLocationList" : "busArrivalList"];
      const empty = code === "4" || code === "04" || list === undefined || list === null ||
        (Array.isArray(list) && list.length === 0);
      return { kind: "ok", body: JSON.stringify(data), empty };
    }
    return { kind: "error", detail: "upstream HTTP " + res.status + (code ? " code " + code : "") };
  } catch (e) {
    const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
    return { kind: "error", detail: timeout ? "upstream timeout" : "upstream connection failed" };
  }
}

export class GbisCache {
  private state: DurableObjectState;
  private env: Env;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const service = url.searchParams.get("service") as GbisService;
    const id = url.searchParams.get("id") ?? "";
    if ((service !== "location" && service !== "arrival") || !/^\d{1,12}$/.test(id)) {
      return Response.json({ error: "bad gbis cache request" }, { status: 400 });
    }
    // Serialize so concurrent requests for the same key cause at most one upstream call
    // and the budget counter is never raced.
    const run = this.chain.then(() => this.get(service, id));
    this.chain = run.catch(() => undefined);
    const reply = await run;
    return new Response(reply.body, { status: reply.status, headers: reply.headers });
  }

  private async get(service: GbisService, id: string): Promise<GbisReply> {
    const now = Date.now();
    const day = kstDay(now);
    const stateKey = "svc:" + service;
    const entryKey = "e:" + service + ":" + id;
    const st: ServiceState = (await this.state.storage.get<ServiceState>(stateKey)) ?? {
      budget: { day, calls: 0, blockedUntil: 0 },
      keys: {},
    };
    if (st.budget.day !== day) st.budget = { day, calls: 0, blockedUntil: 0 };

    // Track recently requested keys (active set) and drop old ones.
    const windowMs = service === "arrival" ? ARRIVAL_WINDOW : ACTIVE_WINDOW;
    for (const [k, v] of Object.entries(st.keys)) {
      if (now - v.lastRequestedAt > windowMs && k !== id && now >= v.nextAttemptAt) delete st.keys[k];
    }
    const ks: KeyState = st.keys[id] ?? { lastRequestedAt: now, failures: 0, nextAttemptAt: 0 };
    ks.lastRequestedAt = now;
    st.keys[id] = ks;
    const active = Object.keys(st.keys).length;

    let entry = await this.state.storage.get<Entry>(entryKey);
    // While there is spare allowance, keep the 30s client poll below the
    // 120s validity horizon. Heavy sustained traffic returns to paced sharing.
    // Neither the hard daily limit nor the upstream backoff is bypassed.
    const spare = allowance(now) - st.budget.calls;
    const ttl = service === "arrival" && spare > ARRIVAL_RESERVE
      ? 90_000 : refreshTtl(service, active, now);
    const age = entry ? now - entry.fetchedAt : Infinity;

    let cacheState: "HIT" | "MISS" | "REFRESH" | "STALE" = "HIT";
    let reason = "";
    let upstreamCalled = false;

    if (!entry || age >= ttl) {
      const allowed = allowance(now);
      if (now < st.budget.blockedUntil) {
        reason = "quota-backoff";
      } else if (now < ks.nextAttemptAt) {
        reason = "error-backoff";
      } else if (st.budget.calls >= DAILY_BUDGET) {
        reason = "daily-budget";
      } else if (st.budget.calls >= allowed) {
        reason = "paced";
      } else {
        // Count before calling so a crash cannot undercount.
        st.budget.calls += 1;
        ks.lastAttemptAt = now;
        upstreamCalled = true;
        await this.state.storage.put(stateKey, st);
        const outcome = await fetchGbis(service, id, this.env);
        if (outcome.kind === "ok") {
          entry = { body: outcome.body, fetchedAt: Date.now(), empty: outcome.empty };
          ks.failures = 0;
          ks.nextAttemptAt = 0;
          await this.state.storage.put(entryKey, entry);
          cacheState = age === Infinity ? "MISS" : "REFRESH";
        } else if (outcome.kind === "quota") {
          const nextMidnight = kstDayStart(now) + DAY;
          st.budget.blockedUntil = Math.min(nextMidnight, Date.now() + QUOTA_BACKOFF);
          st.budget.lastQuotaErrorAt = Date.now();
          reason = "upstream-code-22";
          console.error(JSON.stringify({ message: "GBIS quota exceeded (code 22)", service }));
        } else {
          ks.failures += 1;
          ks.nextAttemptAt = Date.now() + Math.min(ERROR_BACKOFF_BASE * 2 ** (ks.failures - 1), ERROR_BACKOFF_MAX);
          reason = outcome.detail;
          console.error(JSON.stringify({ message: "GBIS upstream error", service, detail: outcome.detail }));
        }
      }
      if (entry && cacheState === "HIT") cacheState = "STALE";
    }

    await this.state.storage.put(stateKey, st);

    const headers: Record<string, string> = {
      "X-Cache": cacheState,
      "X-GBIS-Upstream-Called": upstreamCalled ? "1" : "0",
      "X-GBIS-Refresh-Seconds": String(Math.round(ttl / 1000)),
      "X-GBIS-Active-Keys": String(active),
      "X-GBIS-Budget-Used": String(st.budget.calls),
      "X-GBIS-Budget-Limit": String(DAILY_BUDGET),
    };
    if (reason && cacheState === "STALE") headers["X-Stale-Reason"] = reason;

    if (!entry) {
      // Nothing cached yet and no upstream call allowed (or it failed). Do not emit
      // code 22 here: callers treat 22 as "stop for the day".
      const retry = Math.max(30, Math.min(600, Math.round(ttl / 1000)));
      return {
        status: 503,
        body: JSON.stringify({ error: "GBIS data is not available yet", reason: reason || "not fetched" }),
        headers: { ...headers, "X-Cache": "MISS", "Retry-After": String(retry) },
      };
    }

    const ageNow = Math.max(0, Date.now() - entry.fetchedAt);
    headers["X-Fetched-At"] = new Date(entry.fetchedAt).toISOString();
    headers["X-Age"] = String(Math.round(ageNow / 1000));
    headers["X-Stale"] = cacheState === "STALE" || ageNow >= ttl ? "1" : "0";
    if (headers["X-Stale"] === "1" && cacheState !== "STALE") cacheState = "STALE";
    headers["X-Cache"] = cacheState;
    headers["X-Empty"] = entry.empty ? "1" : "0";
    return { status: 200, body: entry.body, headers };
  }
}
