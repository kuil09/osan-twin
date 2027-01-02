
import { retryDeadline } from "./relay-guard.ts";

const GAUGE = "1101645";
const TTL = 600;
const INFO_TTL = 24 * 60 * 60;
const PENDING_MS = 15_000;
const TEN_MINUTES = TTL * 1000;

type Row = Record<string, unknown>;
type HrfcoEnv = { HRFCO_API_KEY?: string };
type Point = {
  observedAt: string;
  level: number;
  flow: number | null;
  elevation: number | null;
};

const REASONS = [
  "timeout", "network", "http-401", "http-403", "http-429", "http-5xx", "http-other",
  "invalid-response", "no-recent-observation", "pending", "interrupted", "unavailable",
] as const;
type Reason = typeof REASONS[number];
type Mode = "period" | "latest";
type Phase = "headers" | "body";
type Attempt = {at: number; reason: Reason; retryAt?: number; mode?: Mode; phase?: Phase};
type Diagnostic = {reason: Reason; attemptedAt: string; retryAfterSeconds: number};

function diagnostic(at: number, reason: Reason, retryAt = 0): Diagnostic {
  // The upstream attempt remains locked for ten minutes. A pending relay read
  // can finish in the background, so clients may check the stored result sooner.
  const interval = reason === "pending" ? PENDING_MS : TEN_MINUTES;
  return {
    reason,
    attemptedAt: new Date(at).toISOString(),
    retryAfterSeconds: Math.max(0, Math.ceil((Math.max(at + interval, retryAt) - Date.now()) / 1000)),
  };
}

class UpstreamError extends Error {
  reason: Reason;
  retryAt?: number;
  phase?: Phase;
  constructor(reason: Reason, retryAt?: number, phase?: Phase) {
    super("HRFCO request failed");
    this.reason = reason;
    this.phase = phase;
    this.retryAt = retryAt;
  }
}

function httpReason(status: number): Reason {
  if (status === 401 || status === 403 || status === 429) return `http-${status}`;
  return status >= 500 ? "http-5xx" : "http-other";
}

function record(v: unknown): Row | undefined {
  return v !== null && typeof v === "object" && !Array.isArray(v) ? v as Row : undefined;
}

function num(v: unknown): number | null {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const s = String(v).trim();
  if (!/^-?(?:\d+(?:\.\d+)?|\.\d+)$/.test(s)) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

function str(v: unknown): string | null {
  if (typeof v !== "string") return null;
  return v.trim() || null;
}

function dms(v: unknown): number | null {
  const s = str(v);
  if (!s) return null;
  const m = /^(-?\d+)-(\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)$/.exec(s);
  if (!m) return num(s);
  const value = Math.abs(Number(m[1])) + Number(m[2]) / 60 + Number(m[3]) / 3600;
  return Number(((m[1].startsWith("-") ? -1 : 1) * value).toFixed(6));
}

function stamp(ms: number): string {
  return new Date(ms + 9 * 60 * 60 * 1000).toISOString().replace(/[-:T]/g, "").slice(0, 12);
}

function iso(v: unknown): string | null {
  if (typeof v !== "string" || !/^\d{12}$/.test(v)) return null;
  const s = v.slice(0, 4) + "-" + v.slice(4, 6) + "-" + v.slice(6, 8) + "T" +
    v.slice(8, 10) + ":" + v.slice(10, 12) + ":00+09:00";
  const ms = Date.parse(s);
  return Number.isFinite(ms) && stamp(ms) === v ? s : null;
}

export function hrfcoSecrets(env: unknown): string[] {
  const key = (env as HrfcoEnv).HRFCO_API_KEY;
  return key ? [...new Set([key, key.trim()])].filter(Boolean) : [];
}

function scrub(text: string, env: unknown): string {
  let out = text;
  for (const key of hrfcoSecrets(env)) {
    for (const v of new Set([key, encodeURIComponent(key), encodeURIComponent(encodeURIComponent(key))])) {
      out = out.split(v).join("[REDACTED]");
    }
  }
  return out.replace(/(api\.hrfco\.go\.kr\/)[^/\s"'<>]+/gi, "$1[REDACTED]");
}

async function request(env: HrfcoEnv, suffix: string, signal = AbortSignal.timeout(12_000)): Promise<Row[]> {
  const key = env.HRFCO_API_KEY?.trim();
  if (!key) throw new UpstreamError("unavailable");
  let phase: Phase = "headers";
  try {
    const res = await fetch("https://api.hrfco.go.kr/" + encodeURIComponent(key) + "/" + suffix, {
      method: "GET",
      redirect: "manual",
      headers: { "User-Agent": "osan-digital-twin/2.0", Accept: "application/json" },
      signal,
    });
    phase = "body";
    if (!res.ok) {
      await res.body?.cancel().catch(()=>{});
      const retry = res.headers.get("Retry-After");
      const until = retry && [429,503].includes(res.status)
        ? retryDeadline(retry, Date.now(), TEN_MINUTES) : undefined;
      throw new UpstreamError(httpReason(res.status),until);
    }
    const max = 5 * 1024 * 1024;
    let text = "";
    if (res.body) {
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let size = 0;
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.byteLength;
          if (size > max) {
            await reader.cancel();
            throw new UpstreamError("invalid-response");
          }
          text += decoder.decode(value, { stream: true });
        }
        text += decoder.decode();
      } finally {
        reader.releaseLock();
      }
    }
    let data: Row | undefined;
    try {
      data = record(JSON.parse(scrub(text.replace(/^\uFEFF/, ""), env)));
    } catch {
      throw new UpstreamError("invalid-response");
    }
    if (!data || !Array.isArray(data.content)) throw new UpstreamError("invalid-response");
    return data.content.map(record).filter((r): r is Row => !!r && String(r.wlobscd) === GAUGE);
  } catch (e) {
    if (e instanceof UpstreamError) throw e;
    const timeout = signal.aborted || (e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError"));
    throw new UpstreamError(timeout ? "timeout" : "network", undefined, phase);
  }
}

function points(rows: Row[]): Point[] {
  const out: Point[] = [];
  for (const r of rows) {
    const observedAt = iso(r.ymdhm);
    const level = num(r.wl);
    if (observedAt && Date.parse(observedAt) <= Date.now() && level !== null) {
      out.push({ observedAt, level, flow: num(r.fw), elevation: num(r.seawl) });
    }
  }
  return out;
}

type GaugeInfo = {
  code: string;
  name: string;
  address: string | null;
  detailAddress: string | null;
  agency: string | null;
  latitude: number | null;
  longitude: number | null;
  datumElevation: number | null;
  floodWarning: boolean | null;
  thresholds: {
    attention: number | null;
    advisory: number | null;
    warning: number | null;
    serious: number | null;
    plannedFlood: number | null;
    unit: "m";
    labels: Record<string, string>;
  } | null;
};

async function gaugeInfo(env: HrfcoEnv): Promise<GaugeInfo | null> {
  try {
    const rows = await request(env, "waterlevel/info.json");
    const r = rows[0];
    if (!r) return null;
    const thresholds = {
      attention: num(r.attwl),
      advisory: num(r.wrnwl),
      warning: num(r.almwl),
      serious: num(r.srswl),
      plannedFlood: num(r.pfh),
      unit: "m" as const,
      labels: {
        attention: "관심",
        advisory: "주의보",
        warning: "경보",
        serious: "심각",
        plannedFlood: "계획홍수위",
      },
    };
    const hasThresholds = [thresholds.attention, thresholds.advisory, thresholds.warning, thresholds.serious, thresholds.plannedFlood]
      .some((v) => v !== null);
    const info: GaugeInfo = {
      code: GAUGE,
      name: str(r.obsnm) ?? "오산시(탑동대교)",
      address: str(r.addr),
      detailAddress: str(r.etcaddr),
      agency: str(r.agcnm),
      latitude: dms(r.lat),
      longitude: dms(r.lon),
      datumElevation: num(r.gdt),
      floodWarning: r.fstnyn === "Y" ? true : r.fstnyn === "N" ? false : null,
      thresholds: hasThresholds ? thresholds : null,
    };
    return JSON.parse(scrub(JSON.stringify(info), env)) as GaugeInfo;
  } catch (error) {
    if (error instanceof UpstreamError && error.retryAt) throw error;
    console.error(JSON.stringify({ message: "HRFCO info unavailable" }));
    return null;
  }
}

// One observation request per slot across both official formats. When a
// period query stalls, try just this gauge's latest reading in the NEXT
// slot. A short response must meet the same station, age and ordering rules.
function nextMode(previous: Attempt | number | undefined, sample?: Snapshot): Mode {
  if (typeof previous !== "object" || previous.at <= (sample?.fetched ?? 0) ||
      previous.mode === "latest") return "period";
  return ["timeout", "network", "no-recent-observation", "invalid-response"].includes(previous.reason)
    ? "latest" : "period";
}

async function loadSeries(env: HrfcoEnv, mode: Mode): Promise<Point[]> {
  const end = Math.floor(Date.now() / TEN_MINUTES) * TEN_MINUTES;
  const suffix = "waterlevel/list/10M/" + GAUGE;
  const start = end - 24 * 60 * 60 * 1000;
  const range = mode === "period" ? "/" + stamp(start) + "/" + stamp(end) : "";
  const rows = await request(env, suffix + range + ".json");
  const unique = new Map<string, Point>();
  for (const p of points(rows)) {
    if (Date.parse(p.observedAt) >= start) unique.set(p.observedAt, p);
  }
  return [...unique.values()].sort((a,b)=>Date.parse(a.observedAt)-Date.parse(b.observedAt));
}

function levelStatus(level: number, info: GaugeInfo | null): string | null {
  const t = info?.thresholds;
  if (!t) return null;
  const steps: [number | null, string][] = [
    [t.serious, "심각"],
    [t.warning, "경보"],
    [t.advisory, "주의보"],
    [t.attention, "관심"],
  ];
  for (const [threshold, label] of steps) {
    if (threshold !== null && level >= threshold) return label;
  }
  return "정상";
}

type Snapshot = {code: string; series: Point[]; fetched: number};
type StoredInfo = {info: GaugeInfo; expires: number};
type Result = {sample?: Snapshot; info?: GaugeInfo; hit: boolean; problem?: Diagnostic};
const ENDPOINT = "/hrfco/waterlevel";

function currentTime(sample?: Snapshot) {
  const current = sample?.series.at(-1);
  if (!sample || !Number.isFinite(sample.fetched) || sample.code !== GAUGE || !current || !Number.isFinite(current.level)) return NaN;
  const time = Date.parse(current.observedAt);
  if (!Number.isFinite(time) || iso(stamp(time)) !== current.observedAt ||
      time > sample.fetched || sample.fetched > Date.now()) return NaN;
  return time;
}

function errorResponse(status = 503, cors: Record<string,string> = {}, detail?: Diagnostic) {
  return Response.json({error: "Water level unavailable", diagnostic: detail}, {status,headers: {
    ...(detail ? {"Retry-After": String(detail.retryAfterSeconds)} : {}),
    ...cors, "Cache-Control":"no-store", "X-Content-Type-Options":"nosniff",
  }});
}

// One SQLite-backed object for the fixed gauge across all Worker locations.
// Persist the attempt before I/O so a failed call or restart cannot bypass
// the 10-minute interval. Metadata has its own 24h lifetime, never a gate.
export class HrfcoCache {
  private state: DurableObjectState;
  private env: HrfcoEnv;
  private pending?: Promise<Result>;
  constructor(state: DurableObjectState, env: unknown) {
    this.state = state;
    this.env = env as HrfcoEnv;
  }

  private async read(): Promise<Result> {
    const store = this.state.storage;
    const [sample, attempted, saved] = await Promise.all([
      store.get<Snapshot>("sample"), store.get<number | Attempt>("attempt"), store.get<StoredInfo>("info"),
    ]);
    const now = Date.now();
    const info = saved?.info.code === GAUGE && saved.expires > now ? saved.info : undefined;
    // Numeric attempts predate persisted failure details. Keep their cooldown.
    const at = typeof attempted === "number" ? attempted : attempted?.at ?? 0;
    const last = Math.max(at, sample?.fetched ?? 0);
    const retryAt = typeof attempted === "object" ? attempted.retryAt ?? 0 : 0;
    if (last <= now && (now - last < TEN_MINUTES || now < retryAt)) {
      let problem: Diagnostic | undefined;
      if (!sample || at > sample.fetched) {
        let reason = typeof attempted === "object" ? attempted.reason : "unavailable";
        if (reason === "pending" && now - at >= PENDING_MS) reason = "interrupted";
        problem = diagnostic(at, reason, retryAt);
      } else if (now - currentTime(sample) >= 6 * TEN_MINUTES) {
        problem = diagnostic(last, "no-recent-observation");
      }
      return {sample, info, hit:true, problem};
    }
    const mode = nextMode(attempted, sample);
    await store.put("attempt", {at:now, reason:"pending",mode});
    let metadata = info;
    if (!metadata) {
      // A metadata outage must neither poll the daily listing every ten
      // minutes nor prevent the observation endpoint from refreshing.
      const refreshInfo = async () => {
        if ((await store.get<number>("infoRetryAt") ?? 0) > now) return;
        const earliest = now + 60 * 60_000;
        await store.put("infoRetryAt",earliest);
        const value = await gaugeInfo(this.env).catch(async error => {
          if (error instanceof UpstreamError && error.retryAt && error.retryAt > earliest) {
            await store.put("infoRetryAt",error.retryAt);
          }
          return null;
        });
        if (!value) return;
        metadata = value;
        await store.put("info", {info:value,expires:Date.now()+INFO_TTL*1000});
      };
      this.state.waitUntil(refreshInfo().catch(()=>{}));
    }
    const refresh = this.update(now, mode, sample);
    this.state.waitUntil(refresh.catch(()=>{}));
    // Return before the 8s downstream deadline, even on a cold start.
    // The object keeps the original request alive to store a late observation.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([refresh, new Promise<Result>(resolve => {
        timer = setTimeout(() => resolve({sample, hit:true, problem:diagnostic(now, "pending")}), 5_000);
      })]);
      return {...result, info:metadata};
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  private async update(at: number, mode: Mode, sample?: Snapshot): Promise<Result> {
    try {
      const series = await loadSeries(this.env, mode);
      const checked = Date.now();
      const measured = Date.parse(series.at(-1)?.observedAt ?? "");
      if (!Number.isFinite(measured) || measured > checked || checked-measured >= 6*TEN_MINUTES ||
          measured < currentTime(sample)) throw new UpstreamError("no-recent-observation");
      const fresh = {code:GAUGE, series, fetched:checked};
      await this.state.storage.put("sample", fresh);
      return {sample:fresh, hit:false};
    } catch (error) {
      const reason = error instanceof UpstreamError ? error.reason : "unavailable";
      const retryAt = error instanceof UpstreamError ? error.retryAt : undefined;
      const phase = error instanceof UpstreamError && reason === "timeout" ? error.phase : undefined;
      await this.state.storage.put("attempt", {at,reason,retryAt,mode,phase});
      return {sample, hit:true, problem:diagnostic(at,reason,retryAt)};
    }
  }

  // Do not call read(): it can reserve a gauge attempt and refresh metadata.
  // Use only the two existing observation records, even on a cold object.
  private async status() {
    const [sample, attempt] = await Promise.all([
      this.state.storage.get<Snapshot>("sample"), this.state.storage.get<Attempt | number>("attempt"),
    ]);
    const now = Date.now();
    const at = typeof attempt === "number" ? attempt : attempt?.at;
    const attemptedAt = at && Number.isSafeInteger(at) && at > 0 && at <= now ? at : undefined;
    const stamp = Array.isArray(sample?.series) ? currentTime(sample) : NaN;
    const successAt = sample && Number.isSafeInteger(sample.fetched) && stamp > 0 ? sample.fetched : undefined;
    const observedAt = successAt ? stamp : undefined;
    const count = successAt ? sample?.series.length : undefined;
    const laterAttempt = attemptedAt && attemptedAt > (successAt ?? 0);
    const failed = laterAttempt && typeof attempt === "object" ? attempt : undefined;
    const retry = failed?.retryAt;
    const next = Math.max(Math.max(attemptedAt ?? 0, successAt ?? 0) + TEN_MINUTES,
      retry && Number.isSafeInteger(retry) && retry <= now + 86_400_000 ? retry : 0);
    // A successful update leaves its original pending reservation on disk.
    // A newer failed attempt must not erase the last valid observation.
    const reason = !laterAttempt || (failed?.reason === "pending" && now - attemptedAt < PENDING_MS) ? null :
      failed?.reason === "http-429" ? "quota" :
      failed?.reason === "http-401" || failed?.reason === "http-403" ? "denied" :
      failed?.reason === "timeout" ? "timeout" : "unavailable";
    const timeoutAt = reason === "timeout" && (failed?.mode === "period" || failed?.mode === "latest") &&
      (failed.phase === "headers" || failed.phase === "body") ? `${failed.mode}-${failed.phase}` : undefined;
    return { attemptedAt, successAt, observedAt, count, reason, timeoutAt, retryAt: next > now ? next : undefined };
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/status") {
      const headers = { "Cache-Control": "private, no-store" };
      if (request.method !== "GET" || url.search) return Response.json({}, {status:400, headers});
      try {
        return Response.json({water:await this.status()}, {headers});
      } catch {
        return Response.json({}, {status:503, headers});
      }
    }
    if (request.method !== "GET" || url.pathname !== ENDPOINT || url.search) return errorResponse(400);
    if (!this.env.HRFCO_API_KEY?.trim()) return errorResponse();
    try {
      if (!this.pending) {
        this.pending = this.read().finally(()=>{ this.pending=undefined; });
        this.state.waitUntil(this.pending.catch(()=>{}));
      }
      const {sample,info,hit,problem} = await this.pending;
      return hrfcoWaterlevel(sample,info ?? null,hit,this.env,problem);
    } catch {
      return errorResponse();
    }
  }
}

// Only a constant internal path crosses the object boundary. Keep consuming
// the response if the caller disconnects while the first observation loads.
export async function hrfcoCachedWaterlevel(url: URL, env: Pick<Env, "HRFCO_CACHE">,
  ctx: ExecutionContext, cors: Record<string,string>): Promise<Response> {
  if (url.pathname !== ENDPOINT || url.search) return errorResponse(400,cors);
  try {
    const ns = env.HRFCO_CACHE;
    const stub = ns.get(ns.idFromName("hrfco-"+GAUGE), {locationHint:"apac"});
    const pending = stub.fetch("https://gauge.internal"+ENDPOINT).then(async response => ({
      status:response.status, cache:response.headers.get("X-Cache"), body:await response.text(),
    }));
    ctx.waitUntil(pending.then(()=>{},()=>{}));
    const {status,cache,body} = await pending;
    if (status !== 200) {
      // Do not pass through arbitrary infrastructure errors or provider text.
      const detail = JSON.parse(body)?.diagnostic;
      const at = Date.parse(detail?.attemptedAt);
      if (REASONS.includes(detail?.reason) && Number.isFinite(at) && at <= Date.now()) {
        const seconds = detail.retryAfterSeconds;
        const until = Number.isSafeInteger(seconds) && seconds > 0 && seconds <= 86400
          ? Date.now() + seconds * 1000 : 0;
        return errorResponse(503, cors, diagnostic(at, detail.reason, until));
      }
      return errorResponse(503,cors);
    }
    return new Response(scrub(body,env),{headers:{
      ...cors, "Content-Type":"application/json; charset=utf-8", "X-Content-Type-Options":"nosniff",
      "Cache-Control":"no-store", "X-Cache":cache ?? "BYPASS",
    }});
  } catch {
    return errorResponse(503,cors);
  }
}

function hrfcoWaterlevel(sample:Snapshot|undefined, info:GaugeInfo|null, hit:boolean, env:HrfcoEnv, problem?:Diagnostic) {
  const age = Date.now() - currentTime(sample);
  if (!sample || !Number.isFinite(age) || age < 0 || age >= 6*TEN_MINUTES) return errorResponse(503, {}, problem);
  const stale = age >= 2*TEN_MINUTES || Date.now()-sample.fetched >= TEN_MINUTES;
  const series = sample.series;
  const current = series[series.length - 1];
  const body = scrub(JSON.stringify({
    source: "한강홍수통제소",
    gauge: info ? {
      code: info.code,
      name: info.name,
      address: info.address,
      detailAddress: info.detailAddress,
      agency: info.agency,
      latitude: info.latitude,
      longitude: info.longitude,
      datumElevation: info.datumElevation,
      floodWarning: info.floodWarning,
    } : {
      code: GAUGE,
      name: "오산시(탑동대교)",
      address: "경기도 오산시",
      detailAddress: null,
      agency: null,
      latitude: null,
      longitude: null,
      datumElevation: null,
      floodWarning: null,
    },
    currentLevel: current.level,
    observedAt: current.observedAt,
    timezone: "Asia/Seoul",
    flow: current.flow,
    elevation: current.elevation,
    units: { level: "m", flow: "m³/s", elevation: "EL.m" },
    status: levelStatus(current.level, info),
    thresholds: info?.thresholds ?? null,
    intervalMinutes: 10,
    series,
    fetchedAt: new Date(sample.fetched).toISOString(),
    cacheSeconds: TTL,
    stale,
    diagnostic: problem,
  }),env);
  return new Response(body,{headers:{
    "Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store",
    "X-Cache":stale ? "STALE" : hit ? "HIT" : "MISS",
  }});
}
