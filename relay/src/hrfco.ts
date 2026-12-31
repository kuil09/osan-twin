
const GAUGE = "1101645";
const TTL = 600;
const INFO_TTL = 24 * 60 * 60;
const TEN_MINUTES = TTL * 1000;

type Row = Record<string, unknown>;
type HrfcoEnv = { HRFCO_API_KEY?: string };
type Point = {
  observedAt: string;
  level: number;
  flow: number | null;
  elevation: number | null;
};

class UpstreamError extends Error {
  status: number;
  constructor(status: number) {
    super("HRFCO request failed");
    this.status = status;
  }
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

async function request(env: HrfcoEnv, suffix: string): Promise<Row[]> {
  const key = env.HRFCO_API_KEY?.trim();
  if (!key) throw new UpstreamError(503);
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch("https://api.hrfco.go.kr/" + encodeURIComponent(key) + "/" + suffix, {
        method: "GET",
        redirect: "manual",
        headers: { "User-Agent": "osan-digital-twin/2.0", Accept: "application/json" },
        signal: AbortSignal.timeout(12000),
      });
      if (!res.ok) {
        await res.body?.cancel();
        throw new UpstreamError(res.status);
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
              throw new UpstreamError(502);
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
        throw new UpstreamError(502);
      }
      if (!data || !Array.isArray(data.content)) throw new UpstreamError(502);
      return data.content.map(record).filter((r): r is Row => !!r && String(r.wlobscd) === GAUGE);
    } catch (e) {
      if (e instanceof UpstreamError) {
        if (e.status < 500 || attempt >= 1) throw e;
      } else if (attempt >= 1) {
        const timeout = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError");
        throw new UpstreamError(timeout ? 504 : 502);
      }
    }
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
  } catch {
    console.error(JSON.stringify({ message: "HRFCO info unavailable" }));
    return null;
  }
}

async function loadSeries(env: HrfcoEnv): Promise<Point[]> {
  const end = Math.floor(Date.now() / TEN_MINUTES) * TEN_MINUTES;
  const suffix = "waterlevel/list/10M/" + GAUGE;
  let rangeError: unknown;
  try {
    const rows = await request(env, suffix + "/" + stamp(end - 24 * 60 * 60 * 1000) + "/" + stamp(end) + ".json");
    const series = points(rows);
    if (series.length) {
      const unique = new Map<string, Point>();
      for (const p of series) unique.set(p.observedAt, p);
      return [...unique.values()].sort((a, b) => Date.parse(a.observedAt) - Date.parse(b.observedAt));
    }
  } catch (e) {
    rangeError = e;
    if (e instanceof UpstreamError && [401, 403, 429].includes(e.status)) throw e;
  }
  const latest = points(await request(env, suffix + ".json"));
  if (!latest.length) throw rangeError ?? new UpstreamError(502);
  return latest.sort((a,b)=>Date.parse(a.observedAt)-Date.parse(b.observedAt));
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
type Result = {sample?: Snapshot; info?: GaugeInfo; hit: boolean};
const ENDPOINT = "/hrfco/waterlevel";

function currentTime(sample?: Snapshot) {
  const current = sample?.series.at(-1);
  if (!sample || !Number.isFinite(sample.fetched) || sample.code !== GAUGE || !current || !Number.isFinite(current.level)) return NaN;
  const time = Date.parse(current.observedAt);
  if (!Number.isFinite(time) || iso(stamp(time)) !== current.observedAt ||
      time > sample.fetched || sample.fetched > Date.now()) return NaN;
  return time;
}

function errorResponse(status = 503, cors: Record<string,string> = {}) {
  return Response.json({error: "Water level unavailable"}, {status,headers: {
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
      store.get<Snapshot>("sample"), store.get<number>("attempt"), store.get<StoredInfo>("info"),
    ]);
    const now = Date.now();
    const info = saved?.info.code === GAUGE && saved.expires > now ? saved.info : undefined;
    const last = Math.max(attempted ?? 0, sample?.fetched ?? 0);
    if (last <= now && now - last < TEN_MINUTES) return {sample,info,hit:true};
    await store.put("attempt", now);
    let metadata = info;
    if (!metadata) {
      this.state.waitUntil(gaugeInfo(this.env).then(async value => {
        if (!value) return;
        metadata = value;
        await store.put("info", {info:value,expires:Date.now()+INFO_TTL*1000});
      }).catch(()=>{}));
    }
    const refresh = this.update(sample);
    this.state.waitUntil(refresh.catch(()=>{}));
    // Leave time for the application to return the last verified observation.
    // On a cold start keep waiting: the caller may leave but storage must fill.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const fresh = sample && Date.now()-currentTime(sample) < 6*TEN_MINUTES
        ? await Promise.race([refresh, new Promise<undefined>(resolve => {
            timer = setTimeout(() => resolve(undefined), 5_000);
          })])
        : await refresh;
      return {sample:fresh ?? sample, info:metadata, hit:!fresh};
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  private async update(sample?: Snapshot): Promise<Snapshot | undefined> {
    const series = await loadSeries(this.env).catch(()=>[]);
    const checked = Date.now();
    const measured = Date.parse(series.at(-1)?.observedAt ?? "");
    if (!Number.isFinite(measured) || measured > checked || checked-measured >= 6*TEN_MINUTES ||
        measured < currentTime(sample)) return;
    const fresh = {code:GAUGE,series,fetched:checked};
    await this.state.storage.put("sample",fresh);
    return fresh;
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    if (request.method !== "GET" || url.pathname !== ENDPOINT || url.search) return errorResponse(400);
    if (!this.env.HRFCO_API_KEY?.trim()) return errorResponse();
    try {
      if (!this.pending) {
        this.pending = this.read().finally(()=>{ this.pending=undefined; });
        this.state.waitUntil(this.pending.catch(()=>{}));
      }
      const {sample,info,hit} = await this.pending;
      return hrfcoWaterlevel(sample,info ?? null,hit,this.env);
    } catch {
      return errorResponse();
    }
  }
}

// Only a constant internal path crosses the object boundary. Keep consuming
// the response if the caller disconnects while the first observation loads.
export async function hrfcoCachedWaterlevel(url: URL, env: { HRFCO_CACHE: DurableObjectNamespace },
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
    if (status !== 200) return errorResponse(503,cors);
    return new Response(scrub(body,env),{headers:{
      ...cors, "Content-Type":"application/json; charset=utf-8", "X-Content-Type-Options":"nosniff",
      "Cache-Control":"no-store", "X-Cache":cache ?? "BYPASS",
    }});
  } catch {
    return errorResponse(503,cors);
  }
}

function hrfcoWaterlevel(sample:Snapshot|undefined, info:GaugeInfo|null, hit:boolean, env:HrfcoEnv) {
  const age = Date.now() - currentTime(sample);
  if (!sample || !Number.isFinite(age) || age < 0 || age >= 6*TEN_MINUTES) return errorResponse();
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
  }),env);
  return new Response(body,{headers:{
    "Content-Type":"application/json; charset=utf-8","Cache-Control":"no-store",
    "X-Cache":stale ? "STALE" : hit ? "HIT" : "MISS",
  }});
}
