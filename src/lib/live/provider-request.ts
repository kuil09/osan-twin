// Local admission precedes the shared production budget. No key, URL, school,
// user input or query may enter lane names or exception messages.
type Provider = "neis" | "gg" | "gov24";
type Service = "SchoolSchedule" | "mealServiceDietInfo" | "acaInsTiInfo" |
  "elsTimetable" | "misTimetable" | "hisTimetable" | "spsTimetable" | "classInfo" | "schoolMajorinfo" |
  "GGJOBABARECRUSTM" | "JobFndtnPublJob" | "RegionMnyFacltStus" | "serviceDetail";
type Reason = "denied" | "quota" | "unavailable";
type Pause = { until: number; reason: Reason; delay: number; probe?: Promise<void> };
type Lane = { active: Set<Promise<void>>; pauses: Map<string, Pause>; firstFailure?: number };
type State = Partial<Record<Provider,Lane>>;

const runtime = globalThis as typeof globalThis & { osanOriginLanes?: State };
function lane(provider: Provider): Lane {
  const lanes: State = runtime.osanOriginLanes ??= {};
  return lanes[provider] ??= { active: new Set(), pauses: new Map() };
}

export function providerKey(value: string | undefined) {
  if (process.env.VERCEL_ENV === "preview" || (process.env.VERCEL === "1" && process.env.VERCEL_ENV !== "production")) return;
  const key = value?.trim();
  return key && !/^sample|^(?:test|null|undefined)$/i.test(key) ? key : undefined;
}

export class ProviderFailure extends Error {
  readonly reason: Reason;
  readonly status: number;
  constructor(reason: Reason, status = 0) {
    super("Provider unavailable");
    this.reason = reason;
    this.status = status;
  }
}

// Retry-After can be delta seconds or an HTTP date. Malformed values never
// turn a provider outage into a zero-delay retry.
function retryMs(raw: string | null, now: number) {
  const text = raw?.trim() ?? "";
  const ms = /^\d+$/.test(text) ? Number(text) * 1000 :
    /^[a-z]{3,9},? /i.test(text) ? Date.parse(text) - now : NaN;
  return Number.isSafeInteger(now + ms) && ms > 0 ? ms : 0;
}

function pause(state: Lane, service: Service, reason: Reason, status = 0, retryAfter: string | null = null): never {
  const now = Date.now();
  const retry = Math.min(retryMs(retryAfter, now), 24 * 60 * 60_000);
  // A lone Gov24 service ID can fail without affecting its eight neighbours.
  // Multiple failures in a batch or an explicit Retry-After stop the next batch.
  if (service === "serviceDetail" && reason === "unavailable" && !retry &&
      (state.firstFailure == null || now - state.firstFailure > 15_000) && !state.pauses.has(service)) {
    state.firstFailure = now;
    throw new ProviderFailure(reason, status);
  }

  const scope = reason === "unavailable" ? service : "*";
  const previous = state.pauses.get(scope);
  // Failures already in flight are a single wave, not repeated retries.
  const delay = reason === "denied" ? 15 * 60_000 : reason === "quota" ? (retry ? 10_000 : 60_000) :
    previous ? (previous.until > now ? previous.delay : Math.min(300_000, previous.delay * 2)) : 10_000;
  const until = now + Math.max(delay, retry);
  if (!previous || previous.until < until) {
    state.pauses.set(scope, { until, reason, delay });
  }
  throw new ProviderFailure(reason, status);
}

export function blockedUntil(provider: Provider, ...services: Service[]) {
  const { pauses } = lane(provider);
  return Math.max(0, ...["*", ...services].map(scope => pauses.get(scope)?.until ?? 0));
}

export function retryHeaders(provider: Provider, ...services: Service[]) {
  const ms = blockedUntil(provider, ...services) - Date.now();
  return { "Cache-Control":"no-store", "Retry-After":String(Math.max(10, Math.ceil(ms / 1000))) };
}

function inspect(payload: unknown, service: Service) {
  type Result = { RESULT?: {CODE?: unknown} };
  const body = payload as (Result & Partial<Record<Service,{head?: Result[]}[]>>) | null;
  const head = body?.[service]?.[0]?.head;
  return body?.RESULT?.CODE ?? (Array.isArray(head) ? head.find(r => r?.RESULT)?.RESULT?.CODE : undefined);
}

function waitForSlot(ready: Promise<void>, signal?: AbortSignal | null) {
  if (!signal) return ready;
  return new Promise<void>((resolve, reject) => {
    const cancel = () => reject(new ProviderFailure("unavailable"));
    signal.addEventListener("abort", cancel, { once: true });
    ready.then(() => {
      signal.removeEventListener("abort", cancel);
      resolve();
    });
  });
}

export async function providerJson<T = unknown>(provider: Provider, service: Service,
  url: URL | string, init: RequestInit, read: (response: Response) => Promise<T> = response => response.json(),
  dispatch?:{deadline:number; sent:()=>void}): Promise<T> {
  const state = lane(provider);
  const { active, pauses } = state;
  const scopes = ["*", service];
  const limit = provider === "neis" ? 4 : 3;
  // Keep the original operation's deadline while queued. At expiry one
  // attempt probes the blocked scope. Waiters re-check the result before I/O.
  for (;;) {
    if (init.signal?.aborted || (dispatch && Date.now()>=dispatch.deadline)) throw new ProviderFailure("unavailable");
    const pending = scopes.map(k => pauses.get(k));
    const stop = pending.find(p => p && p.until > Date.now());
    if (stop) throw new ProviderFailure(stop.reason);
    const probe = pending.find(p => p?.probe)?.probe;
    if (!probe && active.size < limit) break;
    await waitForSlot(probe ?? Promise.race(active), init.signal);
  }

  let release!: () => void;
  const done = new Promise<void>(resolve => { release = resolve; });
  active.add(done);
  for (const k of scopes) {
    const p = pauses.get(k);
    if (p) p.probe = done;
  }

  const production = process.env.VERCEL_ENV === "production";
  let funded = false;
  try {
    if (!production && (process.env.VERCEL_ENV === "preview" || process.env.VERCEL === "1")) {
      throw new ProviderFailure("unavailable", 503);
    }
    if (production) {
      // Do not switch to direct, unmetered access when persistence fails.
      if (!process.env.DATABASE_URL?.trim()) pause(state, service, "unavailable", 503, "60");
      const budget = await import("./provider-budget");
      let expires: number;
      try {
        // Only the calendar batch owns a dispatch counter. A single school
        // detail still reserves one request. Four simultaneous calendar reads
        // share one SQL reservation, including on a cold cross-region start.
        const bulk = provider==="gg" || service==="acaInsTiInfo" || (service==="SchoolSchedule" && !!dispatch);
        expires = await budget.claimOrigin(provider, bulk, dispatch?.deadline);
      } catch (error) {
        const until = error instanceof budget.BudgetWait ? error.until : Date.now() + 60_000;
        return pause(state, service, "quota", 503, String(Math.max(1,Math.ceil((until-Date.now())/1000))));
      }
      if (Date.now() >= expires || init.signal?.aborted || blockedUntil(provider,service) > Date.now()) {
        throw new ProviderFailure("unavailable");
      }
      funded = true;
    }
    // A request queued before midnight may no longer belong to this day.
    // Count school coverage only at dispatch, never on a rejected allowance.
    if (dispatch) {
      if (Date.now()>=dispatch.deadline || init.signal?.aborted) throw new ProviderFailure("unavailable");
      dispatch.sent();
    }
    const response = await fetch(url, init);
    if (!response.ok) {
      void response.body?.cancel().catch(() => {});
      const status = response.status;
      const reason = status === 401 || status === 403 ? "denied" : status === 429 ? "quota" : "unavailable";
      pause(state, service, reason, status, response.headers?.get("Retry-After"));
    }
    const data = await read(response);
    const code = inspect(data, service);
    if (code === "ERROR-337") {
      const now = Date.now();
      const seconds = Math.ceil((86_400_000 - ((now + 32_400_000) % 86_400_000)) / 1000);
      pause(state, service, "quota", 429, String(seconds));
    }
    if (code === "ERROR-290" || code === "INFO-300") pause(state, service, "denied");
    if (typeof code === "string" && code.startsWith("ERROR-")) pause(state, service, "unavailable");
    // A slower sibling must never clear a more recent block.
    for (const k of scopes) if (pauses.get(k)?.probe === done) pauses.delete(k);
    return data;
  } catch (error) {
    if (error instanceof ProviderFailure) {
      const sharedUntil = pauses.get("*")?.until ?? 0;
      if (funded && sharedUntil > Date.now()) {
        const budget = await import("./provider-budget");
        await budget.holdOrigin(provider, sharedUntil).catch(() => {});
      }
      throw error;
    }
    // Cancelling a sibling of a failed directory is not another origin failure.
    if (init.signal?.aborted && init.signal.reason?.name === "AbortError") throw new ProviderFailure("unavailable");
    return pause(state, service, "unavailable");
  } finally {
    for (const k of scopes) {
      const p = pauses.get(k);
      if (p?.probe === done) delete p.probe;
    }
    active.delete(done);
    release();
  }
}
