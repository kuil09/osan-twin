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
  | { ok: false; error: string; transport: string };

// Each transport consumes budget, even on timeout. Never follow a redirect or
// copy its Location, response text or exception message into diagnostics.
async function fetchIts(service: ItsService, key: string, reserve: () => Promise<boolean>): Promise<FetchOutcome> {
  const spec = SERVICES[service];
  const query = new URLSearchParams({ apiKey: key, ...spec.params, ...bboxParams(spec.bbox) });
  const failures: string[] = [];
  for (const port of [9443, 443]) {
    if (!await reserve()) {
      failures.push("monthly upstream call cap reached");
      break;
    }
    const transport = "https:" + port;
    try {
      const res = await fetch("https://" + ITS_HOST + ":" + port + spec.path + "?" + query, {
        method: "GET",
        redirect: "manual",
        headers: { "User-Agent": "osan-digital-twin/2.0", Accept: "application/json" },
        signal: AbortSignal.timeout(UPSTREAM_TIMEOUT),
      });
      if (!res.ok) {
        failures.push(transport + " HTTP " + res.status);
        await res.body?.cancel();
        // Repeating a rejection or rate limit on a second port is not helpful.
        if (res.status >= 400 && res.status < 500) break;
        continue;
      }
      const text = (await res.text()).replace(/^\uFEFF/, "").trim();
      if (text.length > MAX_BODY) {
        failures.push(transport + " invalid response");
        break;
      }
      let data: unknown;
      try { data = JSON.parse(text); } catch {
        failures.push(transport + " non-JSON response");
        break;
      }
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
      return { ok: true, data, transport };
    } catch (e) {
      const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
      failures.push(transport + (timeout ? " timeout" : " connection failed"));
    }
  }
  return { ok: false, error: failures.join("; "), transport: failures.length > 1 ? "https:9443,443" : "https:9443" };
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
    // Serialize refreshes so concurrent requests share one refresh.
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
        const outcome = await fetchIts(service, key, async () => {
          if (st.calls >= MONTHLY_CAP) return false;
          st.calls++;
          st.lastAttemptAt = Date.now();
          await this.state.storage.put("state", st);
          return true;
        });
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
