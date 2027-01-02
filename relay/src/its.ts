// ITS 국가교통정보센터 (신)교통소통정보 / 돌발상황정보 relay.
// One Durable Object per service shares observations and charged attempts.
// 900 is our conservative default, not a published allowance for every ITS key.

import { readBounded, retryDeadline } from "./relay-guard.ts";

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const KST = 9 * HOUR;

// OSM relation 2409176 (오산시 administrative boundary) bounds.
const OSAN = { minX: 126.9950763, minY: 37.1253116, maxX: 127.1036919, maxY: 37.2002046 };
// Events: about 1.5 km wider so incidents just outside the boundary are included.
const OSAN_WIDE = { minX: 126.978, minY: 37.112, maxX: 127.121, maxY: 37.214 };

export type ItsService = "traffic" | "events";

const SERVICES: Record<ItsService, { path: string; params: Record<string, string>; bbox: typeof OSAN }> = {
  traffic: {
    path: "/newTrafficInfo",
    params: { type: "all", getType: "json" },
    bbox: OSAN,
  },
  events: {
    path: "/eventInfo",
    params: { type: "all", eventType: "all", getType: "json" },
    bbox: OSAN_WIDE,
  },
};

const ITS_HOST = "openapi.its.go.kr";
const REFRESH = 5 * MINUTE;
const MAX_AGE = 10 * MINUTE;
const ERROR_BACKOFF_MAX = HOUR;
const DEFAULT_MONTHLY_CAP = 900;
// Two HTTPS transports per five-minute slot in the longest possible month.
const MAX_USEFUL_CAP = 2 * 31 * 24 * HOUR / REFRESH;
// Leave room for the app and gateway within the 15s caller deadline.
const UPSTREAM_TIMEOUT = 6000;
const SINGLE_TIMEOUT = 11000;
const MAX_BODY = 5 * 1024 * 1024;

type Bbox = typeof OSAN;

type Snapshot = {
  fetchedAt: string;
  upstream: unknown;
  count: number;
};

type Port = 9443 | 443;

type State = {
  snapshot?: Snapshot;
  lastAttemptAt?: number;
  lastSuccessAt?: number;
  failures: number;
  nextAttemptAt: number;
  month: string;
  calls: number;
  deniedAtLimit?: number;
  retryAt?: number;
  lastError?: string;
  lastTransport?: string;
  preferredPort?: Port;
  singleProbe?: boolean;
};

export type ItsResult = {
  status: number;
  body: Record<string, unknown>;
  retrySeconds?: number;
};

function kstMonth(now: number): string {
  const d = new Date(now + KST);
  return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0");
}

// Configure only a verified monthly budget for this particular service.
// HTTP input is never a source of quota settings. Zero pauses upstream calls.
function approvedLimit(env: Env, service: ItsService) {
  const settings = env as Env & { ITS_TRAFFIC_MONTHLY_LIMIT?: string; ITS_EVENTS_MONTHLY_LIMIT?: string };
  const raw = service === "traffic" ? settings.ITS_TRAFFIC_MONTHLY_LIMIT : settings.ITS_EVENTS_MONTHLY_LIMIT;
  if (typeof raw !== "string" || !/^(0|[1-9]\d*)$/.test(raw.trim())) return undefined;
  const limit = Number(raw);
  return Number.isSafeInteger(limit) ? Math.min(limit, MAX_USEFUL_CAP) : undefined;
}

function monthBounds(now: number) {
  const d = new Date(now + KST);
  const year = d.getUTCFullYear(), month = d.getUTCMonth();
  const start = Date.UTC(year, month, 1) - KST;
  const end = Date.UTC(year, month + 1, 1) - KST;
  return { start, end };
}

function pacedCap(now: number, limit: number) {
  const { start, end } = monthBounds(now);
  const initial = Math.min(limit, 30);
  // [start,end) never reaches 100%. Include a final interval at the full cap.
  return Math.min(limit, initial + Math.floor((limit - initial + 1) * (now - start) / (end - start)));
}

// The next cumulative slot is deterministic. An empty relay need not be
// re-polled every minute while waiting for the same slot to become available.
function nextBudgetAt(now: number, used: number, limit: number) {
  if (used < pacedCap(now, limit)) return now;
  const { start, end } = monthBounds(now);
  if (used >= limit) return end;
  const initial = Math.min(limit, 30);
  return start + Math.ceil((used + 1 - initial) * (end - start) / (limit - initial + 1));
}

function releaseDenial(st: State) {
  if (st.deniedAtLimit === undefined) return;
  delete st.deniedAtLimit;
  delete st.lastError;
  // A monthly reset or a higher grant never cancels a separate provider hold.
  st.nextAttemptAt = st.retryAt ?? 0;
  st.failures = 0;
}

function rollMonth(st: State, now: number) {
  const month = kstMonth(now);
  if (st.month !== month) {
    st.month = month;
    st.calls = 0;
    releaseDenial(st);
  }
}

// Legacy workers scheduled 1/2/4/6h from completion. Reconstruct that
// timestamp only for a known transport failure and a matching old delay.
// Rate limits, mixed quota errors and new 5–60 minute timers stay untouched.
function migrateBackoff(st: State, now: number) {
  const attempt = st.lastAttemptAt;
  if (st.retryAt !== undefined || attempt == null || !Number.isSafeInteger(attempt) || attempt <= 0 ||
      !Number.isSafeInteger(st.nextAttemptAt) || now >= st.nextAttemptAt ||
      !Number.isSafeInteger(st.failures) || st.failures < 2) return;
  const previousDelay = st.failures === 2 ? 2 * HOUR : st.failures === 3 ? 4 * HOUR : 6 * HOUR;
  const completed = st.nextAttemptAt - previousDelay;
  // The oldest transport tried up to three endpoints, each capped at 15s.
  if (completed < attempt || completed > now || completed - attempt > MINUTE) return;
  const error = st.lastError ?? "";
  const legacy = /^upstream (?:redirect 30[12378]|error HTTP 5\d\d|timeout|connection failed)$/;
  const transport = /^https:(?:9443|443) (?:HTTP (?:30[12378]|5\d\d)|timeout|connection failed)$/;
  if (!legacy.test(error) && !error.split("; ").every(part => transport.test(part))) return;
  st.nextAttemptAt = completed + ERROR_BACKOFF_MAX;
}

function measurement(value: unknown) {
  if (typeof value !== "string" && typeof value !== "number") return NaN;
  const digits = String(value);
  if (!/^\d{14}$/.test(digits)) return NaN;
  const iso = digits.replace(/(....)(..)(..)(..)(..)(..)/, "$1-$2-$3T$4:$5:$6");
  const t = Date.parse(iso + "+09:00");
  // Date.parse normalizes impossible dates and 24:00 into the following day.
  return Number.isFinite(t) && new Date(t + KST).toISOString().slice(0, 19) === iso ? t : NaN;
}

// Validate both newly fetched and previously persisted snapshots at read
// time. A link dated after collection must never become valid as time passes.
function observation(service: ItsService, snapshot: Snapshot | undefined, now: number) {
  if (!snapshot || (snapshot.upstream as {stale?: boolean} | null)?.stale) return null;
  const checked = Date.parse(snapshot.fetchedAt);
  if (!Number.isFinite(checked) || checked > now || now - checked >= MAX_AGE ||
      new Date(checked).toISOString() !== snapshot.fetchedAt) return null;
  const rows = itemsOf(snapshot.upstream);
  if (!rows) return null;
  if (service === "events") {
    if (rows.some(row => !row || typeof row !== "object" || Array.isArray(row) || (row as { stale?: boolean }).stale)) return null;
    return { items: rows, stamp: checked };
  }
  let stamp = checked;
  const items = [];
  for (const row of rows) {
    if (!row || typeof row !== "object") continue;
    const r = row as Record<string, unknown>;
    const time = measurement(r.createdDate);
    const speed = Number(r.speed);
    const roadName = typeof r.roadName === "string" ? r.roadName.trim() : "";
    if (!Number.isFinite(time) || time > checked || now - time >= MAX_AGE || r.stale ||
        (typeof r.speed !== "number" && typeof r.speed !== "string") ||
        !roadName || roadName === "-" || !Number.isFinite(speed) || speed <= 0 || speed > 200) continue;
    stamp = Math.min(stamp, time);
    items.push({ roadName, speed: String(speed), createdDate: String(r.createdDate) });
  }
  return items.length ? { items, stamp } : null;
}

function bboxParams(b: Bbox): Record<string, string> {
  return {
    minX: b.minX.toFixed(6),
    maxX: b.maxX.toFixed(6),
    minY: b.minY.toFixed(6),
    maxY: b.maxY.toFixed(6),
  };
}

function itemsOf(data: unknown): unknown[] | null {
  if (!data || typeof data !== "object") return null;
  const root = data as Record<string, unknown>;
  const body = (root.body ?? (root.response as Record<string, unknown> | undefined)?.body) as
    | Record<string, unknown>
    | undefined;
  if (!body) return null;
  const items = body.items;
  // An incomplete page must not clear a previously reported incident.
  // A null/missing list requires an explicit zero, never Number(null).
  const zero = body.totalCount === 0 || body.totalCount === "0";
  const list = (rows: unknown[]) =>
    rows.length || body.totalCount === undefined || zero ? rows : null;
  if (Array.isArray(items)) return list(items);
  if (items && typeof items === "object") {
    const inner = (items as Record<string, unknown>).item;
    if (Array.isArray(inner)) return list(inner);
    if (inner) return [inner];
    return inner === null && zero ? [] : null;
  }
  if (zero && (items == null || items === "")) return [];
  return null;
}

function headerOf(data: unknown): Record<string, unknown> | undefined {
  if (!data || typeof data !== "object") return undefined;
  const root = data as Record<string, unknown>;
  const h = root.header ?? (root.response as Record<string, unknown> | undefined)?.header;
  return h && typeof h === "object" ? (h as Record<string, unknown>) : undefined;
}

// ITS (신)교통소통정보 v1.0 §3.2.2. HTTP status alone (including 401 and
// 429) does not distinguish a monthly limit from an unrelated rejection.
function monthlyDenial(data: unknown) {
  if (!data || typeof data !== "object") return false;
  const header = headerOf(data) ?? data as Record<string, unknown>;
  const message = header.resultMsg ?? header.resultMessage;
  return String(header.resultCode ?? "").trim() === "4001" ||
    (typeof message === "string" && message.replace(/\s/g, "").includes("월간API호출한도를초과"));
}

function denialBody(text: string) {
  if (text.startsWith("<")) return /<resultCode>\s*4001\s*<\/resultCode>/.test(text);
  try { return monthlyDenial(JSON.parse(text)); } catch { return false; }
}

type FetchOutcome =
  | { ok: true; data: unknown; transport: string; port: Port }
  | { ok: false; error: string; transport: string; quota?: boolean; retryAt?: number; nextPort?: Port; singleProbe?: boolean };

// Each transport consumes budget, even on timeout. Never follow a redirect or
// copy its Location, response text or exception message into diagnostics.
async function fetchIts(service: ItsService, key: string, state: State, limit: number, reserve: () => Promise<boolean>): Promise<FetchOutcome> {
  const spec = SERVICES[service];
  const query = new URLSearchParams({ apiKey: key, ...spec.params, ...bboxParams(spec.bbox) });
  const failures: string[] = [];
  // An allowlisted transport that worked for this service goes first.
  // After both timed out, alternate one probe per backoff until one responds.
  const first = state.preferredPort === 443 ? 443 : 9443;
  const other: Port = first === 9443 ? 443 : 9443;
  // When pacing leaves one slot, give it the unused fallback time. A
  // month/slot boundary crossed in flight must not trigger a second call.
  const single = state.singleProbe || state.calls + 1 >= pacedCap(Date.now(),limit);
  const ports: Port[] = single ? [first] : [first,other];
  const attempted: Port[] = [];
  let transportErrors = 0;
  let retryAt: number | undefined;
  for (const port of ports) {
    if (!await reserve()) {
      failures.push("monthly upstream call cap reached");
      break;
    }
    attempted.push(port);
    const transport = "https:" + port;
    const quota = { ok: false, error: "ITS monthly quota exceeded", transport, quota: true } as const;
    try {
      const res = await fetch("https://" + ITS_HOST + ":" + port + spec.path + "?" + query, {
        method: "GET",
        redirect: "manual",
        headers: { "User-Agent": "osan-digital-twin/2.0", Accept: "application/json" },
        signal: AbortSignal.timeout(single ? SINGLE_TIMEOUT : UPSTREAM_TIMEOUT),
      });
      if (!res.ok) {
        failures.push(transport + " HTTP " + res.status);
        // A provider hold covers both transports, including a 503 with
        // Retry-After. Never store its raw header or expose the response.
        const retry = res.status === 429 || res.status === 503 ? res.headers.get("Retry-After") : null;
        if ((res.status >= 400 && res.status < 500) || retry !== null) {
          if (retry !== null) retryAt = retryDeadline(retry, Date.now(), 0);
          const text = await readBounded(res, MAX_BODY).catch(() => "");
          if (denialBody(text)) return { ...quota, retryAt };
          break;
        }
        await res.body?.cancel();
        continue;
      }
      let text: string;
      try { text = await readBounded(res, MAX_BODY); }
      catch {
        failures.push(transport + " invalid response");
        break;
      }
      let data: unknown;
      try { data = JSON.parse(text); } catch {
        if (text.startsWith("<") && denialBody(text)) return quota;
        failures.push(transport + " non-JSON response");
        break;
      }
      if (monthlyDenial(data)) return quota;
      const header = headerOf(data);
      const normalized = JSON.stringify(data);
      if ((header && !/^0+$/.test(String(header.resultCode))) || normalized.includes(key) ||
          normalized.includes(encodeURIComponent(key)) || normalized.includes(new URLSearchParams({ k: key }).toString().slice(2)) ||
          /apiKey=/i.test(normalized)) {
        failures.push(transport + " rejected response");
        break;
      }
      const items = itemsOf(data);
      if (!items || (service === "traffic" && !items.length)) {
        failures.push(transport + " invalid result");
        break;
      }
      return { ok: true, data, transport, port };
    } catch (e) {
      transportErrors++;
      const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      failures.push(transport + (timeout ? " timeout" : " connection failed"));
    }
  }
  const offline = transportErrors === attempted.length && transportErrors > 0;
  const exhausted = attempted.length === 1 &&
    (failures.length > 1 || (single && !retryAt && /HTTP [35]\d\d/.test(failures[0])));
  return {
    ok: false, error: failures.join("; "), retryAt, transport:"https:"+attempted.join(","),
    singleProbe: offline && (attempted.length === 2 || state.singleProbe),
    nextPort: (offline && attempted.length === 1) || exhausted ? other : first,
  };
}

export class ItsCache {
  private state: DurableObjectState;
  private env: Env;
  private chain: Promise<unknown> = Promise.resolve();

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const service = url.searchParams.get("service") as ItsService;
    if (service !== "traffic" && service !== "events") {
      return Response.json({ error: "unknown service" }, { status: 400 });
    }
    // This separate read never acquires a slot or triggers a provider call.
    if (url.pathname === "/status") return Response.json(await this.status(service));
    // Serialize refreshes so concurrent requests share one refresh.
    const run = this.chain.then(() => this.get(service));
    this.chain = run.catch(() => undefined);
    const result = await run;
    return Response.json(result.body, {
      status: result.status,
      headers: result.retrySeconds ? { "Retry-After": String(result.retrySeconds) } : undefined,
    });
  }

  private async status(service: ItsService) {
    const now = Date.now();
    const saved = await this.state.storage.get<State>("state");
    // Work on a copy even in test runtimes that return a shared reference.
    const st: State = saved ? {...saved} : {calls:0,month:kstMonth(now),failures:0,nextAttemptAt:0};
    if (!Number.isSafeInteger(st.calls) || st.calls < 0) st.calls = MAX_USEFUL_CAP;
    rollMonth(st, now);
    const configured = approvedLimit(this.env, service);
    const limit = configured ?? DEFAULT_MONTHLY_CAP;
    if (configured !== undefined && st.deniedAtLimit !== undefined && configured > st.deniedAtLimit)
      releaseDenial(st);
    migrateBackoff(st,now);
    const used = st.calls, allowed = pacedCap(now,limit);
    const stamp = Date.parse(st.snapshot?.fetchedAt ?? "") || 0;
    const last = Math.max(st.lastAttemptAt ?? 0, st.lastSuccessAt ?? 0, stamp);
    const next = Math.max(st.nextAttemptAt, last + REFRESH, nextBudgetAt(now,used,limit));
    const sample = observation(service,st.snapshot,now);
    const error = st.lastError ?? "";
    // Enumerate failure types only. Never return payloads, transport strings
    // or error text from the Durable Object, even from an older deployment.
    const reason = !error ? null : st.deniedAtLimit !== undefined ? "quota" :
      /timeout/.test(error) ? "timeout" : /connection failed/.test(error) ? "network" :
      /redirect|HTTP 3\d\d/.test(error) ? "redirect" : /HTTP 40[13]/.test(error) ? "denied" :
      /HTTP 429/.test(error) ? "rate" : /no recent/.test(error) ? "expired" : "upstream";
    const blocked = !(this.env as Env & {ITS_API_KEY?:string}).ITS_API_KEY?.trim() || !limit ? "disabled" :
      st.deniedAtLimit !== undefined || used >= limit ? "quota" : st.nextAttemptAt > now ? "backoff" :
      used >= allowed ? "pacing" : next > now ? "interval" : null;
    return {
      used, allowed, limit, blocked, reason, count: sample?.items.length ?? 0,
      observedAt: sample?.stamp ?? null, attemptedAt: st.lastAttemptAt ?? null,
      successAt: st.lastSuccessAt ?? (stamp || null), retryAt: next > now ? next : null,
    };
  }

  private async get(service: ItsService): Promise<ItsResult> {
    const now = Date.now();
    const st: State = (await this.state.storage.get<State>("state")) ?? {
      failures: 0,
      nextAttemptAt: 0,
      month: kstMonth(now),
      calls: 0,
    };
    // A damaged counter cannot authorize unmetered attempts. The next
    // verified month boundary resets it as usual.
    if (!Number.isSafeInteger(st.calls) || st.calls < 0) st.calls = MAX_USEFUL_CAP;
    const configured = approvedLimit(this.env, service);
    const limit = configured ?? DEFAULT_MONTHLY_CAP;
    const previousDeadline = st.nextAttemptAt;
    const previousDenial = st.deniedAtLimit;
    rollMonth(st, now);
    // An explicitly increased approval may lift a 4001 hold, but must not
    // reset attempts, bypass the five-minute floor or shorten other backoff.
    if (configured !== undefined && st.deniedAtLimit !== undefined && configured > st.deniedAtLimit) {
      releaseDenial(st);
    }
    migrateBackoff(st, now);
    if (st.nextAttemptAt !== previousDeadline || st.deniedAtLimit !== previousDenial) {
      await this.state.storage.put("state", st);
    }
    const key = (this.env as unknown as { ITS_API_KEY?: string }).ITS_API_KEY?.trim() ?? "";
    const last = Math.max(st.lastAttemptAt ?? 0, st.lastSuccessAt ?? 0,
      Date.parse(st.snapshot?.fetchedAt ?? "") || 0);
    let refreshError: string | undefined;
    if (now - last >= REFRESH && now >= st.nextAttemptAt) {
      if (!key) {
        refreshError = "ITS credential is not configured";
      } else if (st.calls >= pacedCap(now, limit)) {
        refreshError = "monthly upstream call budget not available";
      } else {
        const outcome = await fetchIts(service, key, st, limit, async () => {
          const attempt = Date.now();
          rollMonth(st, attempt);
          if (st.calls >= pacedCap(attempt, limit)) return false;
          st.calls++;
          st.lastAttemptAt = attempt;
          await this.state.storage.put("state", st);
          return true;
        });
        st.lastTransport = outcome.transport;
        if (!outcome.ok && outcome.nextPort) st.preferredPort = outcome.nextPort;
        st.singleProbe = !outcome.ok && !!outcome.singleProbe;
        const completed = Date.now();
        if (!outcome.ok && outcome.retryAt !== undefined && outcome.retryAt > completed) st.retryAt = outcome.retryAt;
        else delete st.retryAt;
        const candidate = outcome.ok ? {
          fetchedAt: new Date(completed).toISOString(), upstream: outcome.data, count: itemsOf(outcome.data)!.length,
        } : undefined;
        const sample = observation(service, candidate, completed);
        if (sample && candidate && outcome.ok) {
          st.preferredPort = outcome.port;
          // A confirmed empty incident list clears the old one.
          st.snapshot = candidate;
          st.lastSuccessAt = completed;
          st.failures = 0;
          st.nextAttemptAt = 0;
          st.lastError = undefined;
        } else if (!outcome.ok && outcome.quota) {
          // Charge and block the month of the actual transport, even if
          // its HTTP response arrives after midnight in the next month.
          st.deniedAtLimit = limit;
          st.nextAttemptAt = Math.max(st.retryAt ?? 0, monthBounds(st.lastAttemptAt ?? now).end);
          st.lastError = outcome.error;
        } else {
          st.failures++;
          const backoff = Math.min(REFRESH * 2 ** (st.failures - 1), ERROR_BACKOFF_MAX);
          st.nextAttemptAt = Math.max(st.retryAt ?? 0, completed + backoff);
          st.lastError = outcome.ok ? "no recent ITS observation" : outcome.error;
        }
        await this.state.storage.put("state", st);
      }
    }

    const at = Date.now();
    rollMonth(st, at);
    const meta = {
      service,
      bbox: SERVICES[service].bbox,
      refresh: {
        intervalMinutes: REFRESH / MINUTE,
        month: st.month,
        upstreamCallsThisMonth: st.calls,
        pacedCap: pacedCap(at, limit),
        monthlyCap: limit,
      },
    };
    const sample = observation(service, st.snapshot, at);
    const error = refreshError ?? st.lastError;
    if (!sample || !st.snapshot) {
      const next = Math.max(st.nextAttemptAt, (st.lastAttemptAt ?? last) + REFRESH,
        nextBudgetAt(at, st.calls, limit));
      const retrySeconds = Math.min(86400,Math.max(60, Math.ceil((next-at)/1000)));
      return {status: 503, retrySeconds, body: {
        ...meta, error: "No recent ITS observation", reason: error ?? "observation unavailable",
        fetchedAt: null, observedAt: null, ageSeconds: null, stale: true, count: 0, items: [],
      }};
    }
    return {status: 200, body: {
      ...meta, fetchedAt: st.snapshot.fetchedAt, observedAt: new Date(sample.stamp).toISOString(),
      ageSeconds: Math.floor((at - sample.stamp) / 1000), stale: false,
      count: sample.items.length, items: sample.items,
      ...(error ? { lastRefreshError: error } : {}),
    }};
  }
}
