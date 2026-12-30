// ITS 국가교통정보센터 (신)교통소통정보 / 돌발상황정보 relay.
// Quota is 1,000 calls per month per service, so one Durable Object keeps a single
// global copy of each feed plus a monthly upstream-call counter.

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
const DAY_INTERVAL = 60 * MINUTE; // 06:00-23:59 KST
const NIGHT_INTERVAL = 180 * MINUTE; // 00:00-05:59 KST
const ERROR_BACKOFF_BASE = 60 * MINUTE;
const ERROR_BACKOFF_MAX = 6 * HOUR;
const MONTHLY_CAP = 900;
const UPSTREAM_TIMEOUT = 15000;
const MAX_BODY = 5 * 1024 * 1024;

type Bbox = typeof OSAN;

type Snapshot = {
  fetchedAt: string;
  upstream: unknown;
  count: number;
};

type State = {
  snapshot?: Snapshot;
  lastAttemptAt?: number;
  lastSuccessAt?: number;
  failures: number;
  nextAttemptAt: number;
  month: string;
  calls: number;
  lastError?: string;
  lastTransport?: string;
};

export type ItsResult = {
  status: number;
  body: Record<string, unknown>;
};

function kstMonth(now: number): string {
  const d = new Date(now + KST);
  return d.getUTCFullYear() + "-" + String(d.getUTCMonth() + 1).padStart(2, "0");
}

function refreshInterval(now: number): number {
  const h = new Date(now + KST).getUTCHours();
  return h < 6 ? NIGHT_INTERVAL : DAY_INTERVAL;
}

function bboxParams(b: Bbox): Record<string, string> {
  return {
    minX: b.minX.toFixed(6),
    maxX: b.maxX.toFixed(6),
    minY: b.minY.toFixed(6),
    maxY: b.maxY.toFixed(6),
  };
}

function redactKey(s: string, key: string): string {
  let out = s;
  if (key) {
    for (const v of [key, encodeURIComponent(key)]) out = out.split(v).join("[REDACTED]");
  }
  return out.replace(/(apiKey=)[^&\s"'<>]*/gi, "$1[REDACTED]");
}

function itemsOf(data: unknown): unknown[] | null {
  if (!data || typeof data !== "object") return null;
  const root = data as Record<string, unknown>;
  const body = (root.body ?? (root.response as Record<string, unknown> | undefined)?.body) as
    | Record<string, unknown>
    | undefined;
  if (!body) return null;
  const items = body.items;
  if (Array.isArray(items)) return items;
  if (items && typeof items === "object") {
    const inner = (items as Record<string, unknown>).item;
    if (Array.isArray(inner)) return inner;
    if (inner) return [inner];
    return [];
  }
  if (items === undefined || items === null || items === "") return [];
  return null;
}

function headerOf(data: unknown): Record<string, unknown> | undefined {
  if (!data || typeof data !== "object") return undefined;
  const root = data as Record<string, unknown>;
  const h = root.header ?? (root.response as Record<string, unknown> | undefined)?.header;
  return h && typeof h === "object" ? (h as Record<string, unknown>) : undefined;
}

type FetchOutcome =
  | { ok: true; data: unknown; transport: string }
  | { ok: false; error: string; transport: string; reached: boolean };

async function fetchIts(service: ItsService, key: string): Promise<FetchOutcome> {
  const spec = SERVICES[service];
  const query = new URLSearchParams({ apiKey: key, ...spec.params, ...bboxParams(spec.bbox) }).toString();
  const attempts: { url: string; transport: string }[] = [
    { url: "https://" + ITS_HOST + ":9443" + spec.path + "?" + query, transport: "https:9443" },
    { url: "https://" + ITS_HOST + spec.path + "?" + query, transport: "https:443" },
    { url: "http://" + ITS_HOST + spec.path + "?" + query, transport: "http:80" },
  ];
  let last: FetchOutcome = { ok: false, error: "no attempt", transport: "none", reached: false };
  for (const a of attempts) {
    try {
      const res = await fetch(a.url, {
        method: "GET",
        redirect: "manual",
        headers: { "User-Agent": "osan-digital-twin/2.0", Accept: "application/json" },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT),
      });
      if (res.status >= 300 && res.status < 400) {
        await res.body?.cancel();
        // The plain-HTTP endpoint answers with a redirect loop; never follow it (Location carries the key).
        last = { ok: false, error: "upstream redirect " + res.status, transport: a.transport, reached: true };
        continue;
      }
      const text = redactKey((await res.text()).slice(0, MAX_BODY), key).replace(/^\uFEFF/, "").trim();
      let data: unknown;
      try {
        data = JSON.parse(text);
      } catch {
        last = { ok: false, error: "upstream non-JSON response (HTTP " + res.status + ")", transport: a.transport, reached: true };
        continue;
      }
      const header = headerOf(data);
      const code = header ? String(header.resultCode ?? "") : "";
      if (!res.ok || (header && !["0", "00"].includes(code))) {
        const msg = header ? String(header.resultMsg ?? "") : "";
        last = { ok: false, error: "upstream error HTTP " + res.status + (code ? " code " + code : "") + (msg ? " " + msg : ""), transport: a.transport, reached: true };
        continue;
      }
      if (itemsOf(data) === null) {
        last = { ok: false, error: "unexpected upstream shape", transport: a.transport, reached: true };
        continue;
      }
      return { ok: true, data, transport: a.transport };
    } catch (e) {
      const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      last = { ok: false, error: timeout ? "upstream timeout" : "upstream connection failed", transport: a.transport, reached: false };
    }
  }
  return last;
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
    // Serialize refreshes so concurrent requests cause at most one upstream call.
    const run = this.chain.then(() => this.get(service));
    this.chain = run.catch(() => undefined);
    const result = await run;
    return Response.json(result.body, { status: result.status });
  }

  private async get(service: ItsService): Promise<ItsResult> {
    const now = Date.now();
    const st: State = (await this.state.storage.get<State>("state")) ?? {
      failures: 0,
      nextAttemptAt: 0,
      month: kstMonth(now),
      calls: 0,
    };
    const month = kstMonth(now);
    if (st.month !== month) {
      st.month = month;
      st.calls = 0;
    }

    const key = (this.env as unknown as { ITS_API_KEY?: string }).ITS_API_KEY?.trim() ?? "";
    const age = st.snapshot ? now - Date.parse(st.snapshot.fetchedAt) : Infinity;
    const due = !st.snapshot || age >= refreshInterval(now);
    let refreshed = false;
    let refreshError: string | undefined;

    if (due && now >= st.nextAttemptAt) {
      if (!key) {
        refreshError = "ITS credential is not configured";
      } else if (st.calls >= MONTHLY_CAP) {
        refreshError = "monthly upstream call cap reached";
      } else {
        // Count the call before making it so a crash cannot undercount.
        st.calls += 1;
        st.lastAttemptAt = now;
        await this.state.storage.put("state", st);
        const outcome = await fetchIts(service, key);
        st.lastTransport = outcome.transport;
        if (outcome.ok) {
          const items = itemsOf(outcome.data) ?? [];
          st.snapshot = { fetchedAt: new Date().toISOString(), upstream: outcome.data, count: items.length };
          st.lastSuccessAt = Date.now();
          st.failures = 0;
          st.nextAttemptAt = 0;
          st.lastError = undefined;
          refreshed = true;
        } else {
          st.failures += 1;
          const backoff = Math.min(ERROR_BACKOFF_BASE * 2 ** (st.failures - 1), ERROR_BACKOFF_MAX);
          st.nextAttemptAt = Date.now() + backoff;
          st.lastError = outcome.error;
          refreshError = outcome.error;
        }
        await this.state.storage.put("state", st);
      }
    }

    const spec = SERVICES[service];
    const meta = {
      service,
      bbox: spec.bbox,
      refresh: {
        dayIntervalMinutes: DAY_INTERVAL / MINUTE,
        nightIntervalMinutes: NIGHT_INTERVAL / MINUTE,
        month: st.month,
        upstreamCallsThisMonth: st.calls,
        monthlyCap: MONTHLY_CAP,
      },
    };

    if (!st.snapshot) {
      return {
        status: 503,
        body: {
          error: "ITS data is not available yet",
          reason: refreshError ?? st.lastError ?? (now < st.nextAttemptAt ? "backing off after upstream error" : "not fetched"),
          fetchedAt: null,
          ...meta,
        },
      };
    }

    const items = itemsOf(st.snapshot.upstream) ?? [];
    const fresh = refreshed || (!due && !refreshError);
    return {
      status: 200,
      body: {
        fetchedAt: st.snapshot.fetchedAt,
        ageSeconds: Math.max(0, Math.round((Date.now() - Date.parse(st.snapshot.fetchedAt)) / 1000)),
        stale: !fresh && Date.now() - Date.parse(st.snapshot.fetchedAt) >= refreshInterval(Date.now()),
        count: items.length,
        items,
        upstream: st.snapshot.upstream,
        ...(refreshError || st.lastError ? { lastRefreshError: refreshError ?? st.lastError } : {}),
        ...meta,
      },
    };
  }
}
