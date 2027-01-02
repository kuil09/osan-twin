import { DEFAULT_GRID, KMA_BASE, KMA_GRIDS, KMA_PATHS, kmaBaseTime } from "./kma.ts";
import { StorageQueue, readBounded, retryDeadline } from "./relay-guard.ts";
import { xmlToJson } from "./xml.ts";

const API = "https://apis.data.go.kr";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const KST = 9 * HOUR;
const MAX_BODY = 5 * 1024 * 1024;
const PART = 96 * 1024;
const AUTH_COOLDOWN = 30 * MINUTE;
const MAIN_GRID = DEFAULT_GRID.nx + "," + DEFAULT_GRID.ny;
const operations: Record<string, string> = {
  "/kma/ncst": "getUltraSrtNcst",
  "/kma/ultrafcst": "getUltraSrtFcst",
  "/kma/vilage": "getVilageFcst",
};

type Family = "kma" | "air" | "clinic" | "pharmacy";
type Target = {
  family: Family;
  slot: string;
  bucket: string;
  url: string;
  params: Record<string, string>;
  ttl: number;
  nextIssue?: number;
  cap: number;
  burst: number;
  timeout: number;
};

function only(params: URLSearchParams, names: string[]) {
  for (const name of params.keys()) {
    if (!names.includes(name) || params.getAll(name).length !== 1) return false;
  }
  return true;
}

// Both the public handler and the object validate inputs. Never accept a URL,
// a credential, a publication date or a refresh flag supplied by a client.
export function readingTarget(url: URL, now: number): Target | null {
  const path = url.pathname;
  const q = url.searchParams;
  if (KMA_PATHS.includes(path)) {
    if (!only(q, ["nx", "ny"]) || q.has("nx") !== q.has("ny")) return null;
    const nx = q.get("nx") ?? String(DEFAULT_GRID.nx);
    const ny = q.get("ny") ?? String(DEFAULT_GRID.ny);
    const grid = nx + "," + ny;
    if (!KMA_GRIDS.has(grid)) return null;
    const { base_date, base_time } = kmaBaseTime(path, now);
    // Do not re-download an identical issue every time an edge cache expires.
    const base = Date.UTC(+base_date.slice(0, 4), +base_date.slice(4, 6) - 1, +base_date.slice(6),
      +base_time.slice(0, 2), +base_time.slice(2)) - KST;
    const minutes = path === "/kma/vilage" ? 190 : path === "/kma/ultrafcst" ? 75 : 100;
    return {
      family: "kma", slot: path + ":" + grid, bucket: grid,
      url: KMA_BASE + "/" + operations[path],
      params: { pageNo: "1", numOfRows: "1000", dataType: "JSON", base_date, base_time, nx, ny },
      nextIssue: base + minutes * MINUTE, ttl: path === "/kma/vilage" ? 30 * MINUTE : 10 * MINUTE,
      cap: 72, burst: 8, timeout: 4800,
    };
  }
  if (path === "/airkorea") {
    if (!only(q, ["stationName"]) || (q.get("stationName") ?? "오산동").normalize("NFC") !== "오산동") return null;
    return {
      family: "air", slot: path, bucket: "osan",
      url: API + "/B552584/ArpltnInforInqireSvc/getMsrstnAcctoRltmMesureDnsty",
      params: { returnType: "json", numOfRows: "5", pageNo: "1", stationName: "오산동", dataTerm: "DAILY", ver: "1.3" },
      ttl: 10 * MINUTE, cap: 168, burst: 8, timeout: 6500,
    };
  }
  if (path === "/nmc/pharmacy" || path === "/nmc/clinic") {
    if (!only(q, ["pageNo", "numOfRows"])) return null;
    const page = q.get("pageNo") ?? "1";
    if (!/^[1-4]$/.test(page) || (q.get("numOfRows") ?? "500") !== "500") return null;
    const pharmacy = path === "/nmc/pharmacy";
    return {
      family: pharmacy ? "pharmacy" : "clinic", slot: path + ":" + page, bucket: page,
      url: API + (pharmacy
        ? "/B552657/ErmctInsttInfoInqireService/getParmacyListInfoInqire"
        : "/B552657/HsptlAsembySearchService/getHsptlMdcncListInfoInqire"),
      params: { Q0: "경기도", Q1: "오산시", pageNo: page, numOfRows: "500" },
      ttl: 12 * HOUR, cap: 4, burst: 2, timeout: 10_000,
    };
  }
  return null;
}

type Row = Record<string, unknown>;
function obj(value: unknown): Row | undefined {
  return value && typeof value === "object" && !Array.isArray(value) ? value as Row : undefined;
}

const fields: Record<Family, RegExp> = {
  kma: /^(?:baseDate|baseTime|category|nx|ny|obsrValue|fcstDate|fcstTime|fcstValue)$/,
  air: /^(?:dataTime|stationName|mangName|sidoName|dataType|(?:pm10|pm25|so2|no2|co|o3|khai)(?:Value|Grade|Flag|Value24|Grade1h))$/,
  pharmacy: /^(?:hpid|rnum|duty(?:Name|Addr|Div|DivNam|Tel1|Time[1-8][sc])|wgs84(?:Lat|Lon)|postCdn[12])$/,
  clinic: /^(?:hpid|rnum|duty(?:Name|Addr|Div|DivNam|Emcls|EmclsName|Eryn|Tel[13]|Time[1-8][sc])|wgs84(?:Lat|Lon)|postCdn[12])$/,
};

type Failure = "quota" | "denied" | "timeout" | "unavailable" | "incomplete";
type Reading = { text: string; observedAt?: number; count?: number; firstPageValid?: boolean };
type Rejected = { blockedUntil?: number; retryAt?: number; reason?: Failure; count?: number };
type Outcome = Reading | Rejected;

// Mirror the app's representative measurement. A forecast issue, an HTTP
// timestamp or a row containing only missing values is not an observation.
function observedAt(target: Target, items: Row[]) {
  if (target.slot === "/kma/ncst:" + MAIN_GRID) {
    const temperature = items.reduce<unknown>((previous, row) => row.category === "T1H" ? row.obsrValue : previous, undefined);
    if (String(temperature ?? "").trim() && Number.isFinite(Number(temperature))) {
      // The base date and hour were verified against each returned row.
      const date = target.params.base_date;
      return Date.UTC(+date.slice(0,4), +date.slice(4,6)-1, +date.slice(6), +target.params.base_time.slice(0,2)) - KST;
    }
  }
  if (target.family === "air") {
    const present = (v: unknown) => !["", "-"].includes(String(v ?? "").trim());
    const hour = items.find(r => present(r.pm10Value) || present(r.pm25Value))?.dataTime;
    if (typeof hour !== "string" || !/^\d{4}-\d\d-\d\d (?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)$/.test(hour)) return;
    // The final hourly reading may use the previous day's 24:00.
    // Validate the original date before adding a day, including in February.
    const date = hour.slice(0, 10);
    const midnight = Date.parse(date);
    if (Number.isFinite(midnight) && new Date(midnight).toISOString().slice(0,10) === date) {
      return midnight - KST + Number(hour.slice(11,13)) * HOUR + Number(hour.slice(14)) * MINUTE;
    }
  }
}

// A published first page can still be unusable by fetchPlacePages in
// src/lib/live/places.ts. Validate only that page, never imply that later
// pages or opening hours were verified. No identifiers leave this function.
function validMedicalPage(items: Row[], meta: Row) {
  const total = Number(meta.totalCount);
  if (!Number.isSafeInteger(total) || total < 1 || total > 2000 ||
      items.length !== Math.min(total, 500) || (meta.pageNo !== undefined && Number(meta.pageNo) !== 1)) return false;
  const ids = new Set<string>();
  for (const item of items) {
    const id = String(item.hpid ?? "").trim();
    const lat = Number(item.wgs84Lat), lon = Number(item.wgs84Lon);
    if (!id || ids.has(id) || !String(item.dutyName ?? "").trim() ||
        !(lat > 0 && lat <= 90) || !(lon > 0 && lon <= 180)) return false;
    ids.add(id);
  }
  return true;
}

function publicBody(target: Target, data: unknown, code: string): Outcome | null {
  const root = obj(data);
  const response = obj(root?.response) ?? root;
  const body = obj(response?.body);
  const weather = target.family === "kma";
  const air = target.family === "air";
  const firstPage = !weather && !air && target.params.pageNo === "1";
  const empty = !weather && !air && ["03", "3", "04", "4"].includes(code);
  if (!empty && code !== "0" && code !== "00") return null;
  const raw = air ? body?.items : obj(body?.items)?.item;
  const rows = Array.isArray(raw) ? raw : raw == null ? [] : [raw];
  if (rows.length > Number(target.params.numOfRows) || (empty && rows.length) ||
      (!rows.length && (weather || air || (!empty && Number(body?.totalCount) !== 0)))) {
    return firstPage ? { reason: "incomplete", count: rows.length ? undefined : 0 } : null;
  }
  const items: Row[] = [];
  for (const entry of rows) {
    const row = obj(entry);
    if (!row) return null;
    if (weather) {
      if (String(row.baseDate) !== target.params.base_date || String(row.baseTime).padStart(4, "0") !== target.params.base_time ||
          String(row.nx) !== target.params.nx || String(row.ny) !== target.params.ny ||
          typeof row.category !== "string") return null;
      row.baseDate = target.params.base_date;
      row.baseTime = target.params.base_time;
    } else if (air) {
      if (typeof row.dataTime !== "string" || (row.stationName != null && row.stationName !== "오산동")) return null;
    } else if (typeof row.dutyName !== "string" || typeof row.dutyAddr !== "string" || !row.dutyAddr.includes("오산시")) {
      // A single missing or out-of-scope address does not invalidate
      // the other Osan clinics in the same provider page.
      continue;
    }
    const item: Row = {};
    for (const [name, value] of Object.entries(row)) {
      if (fields[target.family].test(name) && (value === null || typeof value === "number" ||
          (typeof value === "string" && value.length <= 1024))) item[name] = value;
    }
    items.push(item);
  }
  if (rows.length && !items.length) return firstPage ? { reason: "incomplete", count: 0 } : null;
  const meta: Row = {};
  for (const field of ["numOfRows", "pageNo", "totalCount"]) {
    const v = body?.[field];
    if ((typeof v === "number" || typeof v === "string") && /^\d{1,9}$/.test(String(v))) meta[field] = v;
  }
  const text = JSON.stringify({ response: {
    header: { resultCode: code.padStart(2, "0") },
    body: { ...meta, items: air ? items : { item: items } },
  } });
  return { text, observedAt: observedAt(target, items), count: weather || air ? undefined : items.length,
    firstPageValid: firstPage ? validMedicalPage(items, meta) : undefined };
}

function credential(env: Env, family: Family) {
  if (family === "kma") return env.KMA_AUTHKEY?.replace(/\s/g, "");
  const raw = env.DATA_GO_KR_KEY;
  return raw && /^(?:[^%]|%[0-9a-fA-F]{2})+$/.test(raw) ? decodeURIComponent(raw) : raw;
}

function safe(text: string, key: string) {
  const encoded = encodeURIComponent(key);
  return ![key, encoded, encodeURIComponent(encoded), new URLSearchParams({ k: key }).toString().slice(2),
    JSON.stringify(key).slice(1, -1)].some(token => token && text.includes(token)) &&
    !/(?:serviceKey|authKey|apiKey)\s*=/i.test(text);
}

async function upstream(target: Target, key: string): Promise<Outcome> {
  const auth = target.family === "kma" ? "authKey" : "serviceKey";
  const query = new URLSearchParams({ [auth]: key, ...target.params });
  try {
    const res = await fetch(target.url + "?" + query, {
      headers: { Accept: "application/json, application/xml", "User-Agent": "osan-digital-twin/2.0" },
      redirect: "manual", signal: AbortSignal.timeout(target.timeout),
    });
    const delay = res.headers.get("Retry-After");
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      if ([401, 403, 429].includes(res.status)) return {
        blockedUntil: retryDeadline(delay, Date.now(), AUTH_COOLDOWN),
        reason: res.status === 429 ? "quota" : "denied",
      };
      return { retryAt: retryDeadline(delay, Date.now(), MINUTE) };
    }
    const text = await readBounded(res, MAX_BODY);
    const data = text.startsWith("<") ? xmlToJson(text) : JSON.parse(text);
    const root = obj(data);
    const gateway = obj(obj(root?.OpenAPI_ServiceResponse)?.cmmMsgHeader);
    const header = obj((obj(root?.response) ?? root)?.header);
    const code = String(gateway?.returnReasonCode ?? header?.resultCode ?? "");
    if (code === "22") return { blockedUntil: retryDeadline(delay, Date.now(), AUTH_COOLDOWN), reason: "quota" };
    if (gateway) return {};
    const reading = publicBody(target, data, code);
    if (!reading || !("text" in reading)) return reading ?? {};
    if (!safe(reading.text, key) || new TextEncoder().encode(reading.text).byteLength > MAX_BODY) return {};
    return reading;
  } catch (error) {
    // No second attempt, raw exception, response body or credential in diagnostics.
    return { reason: obj(error)?.name === "TimeoutError" ? "timeout" : "unavailable" };
  }
}

type RecordState = {
  failures: number;
  retryAt: number;
  expires: number;
  parts: number;
  // Optional metadata for old manifests. No extra writes or body reads.
  attemptedAt?: number;
  successAt?: number;
  // Old first-page successAt fields meant HTTP delivery only.
  verifiedMedicalAt?: number;
  observedAt?: number;
  count?: number;
  reason?: Failure;
};
type Ledger = {
  day: number;
  calls: Record<string, number>;
  blockedUntil: number;
  blockedReason?: Failure;
  records: Record<string, RecordState>;
};
type Reply = { text: string; cache: "HIT" | "MISS"; expires: number } | { retryAt: number };
type Reserved = { record: RecordState; work: "read" | "refresh" } | { retryAt: number };

function budgetWait(target: Target, day: number, used: number, now: number) {
  const start = day * DAY - KST;
  const allowed = Math.min(target.cap, target.burst + Math.floor(target.cap * (now - start) / DAY));
  return used < allowed ? 0 : used >= target.cap ? start + DAY :
    start + Math.ceil((used - target.burst + 1) * DAY / target.cap);
}

function failed(retryAt: number) {
  return Response.json({ error: "Reading unavailable" }, { status: 503, headers: {
    "Cache-Control": "no-store", "X-Cache": "BYPASS",
    "Retry-After": String(Math.max(1, Math.ceil((retryAt - Date.now()) / 1000))),
  } });
}

// One durable object per provider operation family. Each Osan weather cell
// has its own share across all three KMA operations. Cold starts cannot
// reset reservations. Store UTF-8 chunks below the storage value limit.
export class PublicReadingCache {
  private state: DurableObjectState;
  private env: Env;
  private queue = new StorageQueue();
  private otherGridRefreshes = 0;
  private pending = new Map<string, Promise<Reply>>();

  constructor(state: DurableObjectState, env: Env) {
    this.state = state;
    this.env = env;
  }

  private async ledger(now: number): Promise<Ledger> {
    const day = Math.floor((now + KST) / DAY);
    const data = await this.state.storage.get<Ledger>("ledger") ??
      { day, calls: {}, blockedUntil: 0, records: {} };
    if (!Number.isSafeInteger(data.day) || data.day > day || !Number.isFinite(data.blockedUntil)) {
      throw Error("Invalid reading budget");
    }
    if (day !== data.day) {
      data.day = day;
      data.calls = {};
    }
    return data;
  }

  private reserve(target: Target): Promise<Reserved> {
    return this.queue.run(async (): Promise<Reserved> => {
      const now = Date.now();
      const data = await this.ledger(now);
      const record = data.records[target.slot] ?? { expires: 0, parts: 0, retryAt: 0, failures: 0 };
      if (record.expires > now && record.parts) return { record, work: "read" };
      const retryAt = Math.max(data.blockedUntil, record.retryAt);
      if (retryAt > now) return { retryAt };
      const used = data.calls[target.bucket] ?? 0;
      if (!Number.isSafeInteger(used) || used < 0) throw Error("Invalid reading counter");
      const wait = budgetWait(target, data.day, used, now);
      if (wait) return { retryAt: wait };
      // Leave capacity for all three city-hall products even during a
      // simultaneous cold miss across the six other public cells.
      const secondary = target.family === "kma" && target.bucket !== MAIN_GRID;
      if (secondary && this.otherGridRefreshes >= 3) return { retryAt: now + MINUTE };
      data.calls[target.bucket] = used + 1;
      record.attemptedAt = now;
      delete record.reason;
      record.expires = 0;
      record.retryAt = now + MINUTE;
      data.records[target.slot] = record;
      await this.state.storage.put("ledger", data);
      if (secondary) this.otherGridRefreshes++;
      return { record, work: "refresh" };
    });
  }

  private async load(target: Target, key: string): Promise<Reply> {
    const choice = await this.reserve(target);
    if ("retryAt" in choice) return choice;
    const store = this.state.storage;
    const record = choice.record;
    const part = (n: number) => target.slot + ":" + n;
    if (choice.work === "read") {
      const chunks = await store.get<Uint8Array>(Array.from({ length: record.parts }, (_, i) => part(i)));
      const decoder = new TextDecoder();
      let text = "";
      for (let i = 0; i < record.parts; i++) {
        const bytes = chunks.get(part(i));
        if (!bytes) return { retryAt: record.expires };
        text += decoder.decode(bytes, { stream: true });
      }
      return { text: text + decoder.decode(), cache: "HIT", expires: record.expires };
    }

    const result = await upstream(target, key).finally(() => {
      if (target.family === "kma" && target.bucket !== MAIN_GRID) this.otherGridRefreshes--;
    });
    const now = Date.now();
    if ("text" in result) {
      const bytes = new TextEncoder().encode(result.text);
      const parts = Math.ceil(bytes.length / PART);
      // A pre-reservation invalidates the old manifest before replacing data.
      // Publish the new manifest only after all parts have been committed.
      for (let i = 0; i < parts; i++) {
        await store.put(part(i), bytes.slice(i * PART, (i + 1) * PART));
      }
      if (record.parts > parts) await store.delete(Array.from({length: record.parts - parts}, (_, i) => part(parts + i)));
      record.parts = parts;
      record.expires = target.nextIssue ?? now + target.ttl;
      record.failures = 0;
      record.retryAt = 0;
      const measured = target.family === "air" || target.slot === "/kma/ncst:" + MAIN_GRID;
      if (result.firstPageValid !== undefined) {
        record.count = result.count;
        if (result.firstPageValid) record.verifiedMedicalAt = now;
        else record.reason = "incomplete";
      } else if (measured && (!result.observedAt || result.observedAt > now)) {
        record.reason = "unavailable";
      } else {
        record.successAt = now;
        record.observedAt = result.observedAt;
        record.count = result.count;
      }
    } else {
      record.reason = result.reason ?? "unavailable";
      if (record.reason === "incomplete") record.count = result.count;
      record.failures++;
      record.retryAt = Math.max(result.retryAt ?? 0, now + Math.min(15 * MINUTE, MINUTE * 2 ** (record.failures - 1)));
    }
    return this.queue.run(async (): Promise<Reply> => {
      const data = await this.ledger(Date.now());
      if (!("text" in result) && result.blockedUntil && result.blockedUntil > data.blockedUntil) {
        data.blockedUntil = result.blockedUntil;
        data.blockedReason = result.reason;
      }
      data.records[target.slot] = record;
      await store.put("ledger", data);
      return "text" in result
        ? { text: result.text, cache: "MISS", expires: record.expires }
        : { retryAt: Math.max(data.blockedUntil, record.retryAt) };
    });
  }

  // Only one small manifest read. Do not enter reserve(), reset a KST day,
  // inspect customer-facing body chunks, or wait for a provider refresh.
  private async status(family: Family) {
    const data = await this.state.storage.get<Ledger>("ledger");
    const now = Date.now();
    const day = Math.floor((now + KST) / DAY);
    if (data && (!Number.isSafeInteger(data.day) || data.day > day ||
        !obj(data.calls) || !obj(data.records) || !Number.isSafeInteger(data.blockedUntil))) {
      throw Error("Invalid reading status");
    }
    const path = family === "kma" ? "/kma/ncst" : family === "air" ? "/airkorea" : "/nmc/" + family;
    const target = readingTarget(new URL(path, "https://readings.internal"), now);
    if (!target) throw Error("Invalid reading target");
    const medical = family === "clinic" || family === "pharmacy";
    const buckets = medical ? ["1", "2", "3", "4"] : family === "kma" ? [...KMA_GRIDS] : ["osan"];
    const calls = data?.day === day ? data.calls : {};
    let used = 0;
    for (const bucket of buckets) {
      const n = calls[bucket] ?? 0;
      if (!Number.isSafeInteger(n) || n < 0 || n > target.cap) throw Error("Invalid reading counter");
      used += n;
    }
    // Budgets cover the whole family, measurements refer only to the city
    // hall observation, Osan-dong PM reading or filtered first medical page.
    const record = data?.records[target.slot];
    const stamp = (n?: number) => n && Number.isSafeInteger(n) && n > 0 && n <= now ? n : undefined;
    const attemptedAt = stamp(record?.attemptedAt);
    // Do not infer successful validation from a legacy cache expiry.
    const successAt = stamp(medical ? record?.verifiedMedicalAt : record?.successAt);
    const observed = stamp(record?.observedAt);
    const observedAt = !medical && observed && successAt && observed <= successAt ? observed : undefined;
    const rows = record?.count;
    const count = medical && typeof rows === "number" && Number.isSafeInteger(rows) &&
      rows >= 0 && rows <= Number(target.params.numOfRows) ? rows : undefined;
    const wait = (n?: number) => n && Number.isSafeInteger(n) && n > now && n <= now + DAY ? n : 0;
    const blocked = wait(data?.blockedUntil);
    const spent = calls[target.bucket] ?? 0;
    const retryAt = Math.max(blocked, wait(record?.retryAt), wait(record?.expires), budgetWait(target,day,spent,now));
    const interrupted = !record?.expires && attemptedAt && attemptedAt > (successAt ?? 0) && now - attemptedAt >= MINUTE;
    let reason = record?.reason;
    if (blocked) reason = data?.blockedReason ?? "unavailable";
    else if (!reason && (record?.failures || interrupted)) reason = "unavailable";
    else if (!reason && spent >= target.cap && !wait(record?.expires)) reason = "quota";
    // Even an older, malformed manifest cannot put a stored string on the wire.
    return { used, limit: target.cap * buckets.length, attemptedAt, successAt, observedAt, count,
      retryAt: retryAt || undefined, reason: reason === "denied" || reason === "quota" || reason === "timeout" ||
        (medical && reason === "incomplete") ? reason : reason ? "unavailable" : null };
  }

  async fetch(request: Request) {
    const url = new URL(request.url);
    if (url.pathname === "/status") {
      const headers = { "Cache-Control": "private, no-store" };
      const family = url.searchParams.get("family");
      if (request.method !== "GET" || !only(url.searchParams, ["family"]) ||
          (family !== "kma" && family !== "air" && family !== "clinic" && family !== "pharmacy")) {
        return Response.json({}, { status: 400, headers });
      }
      try {
        return Response.json({ [family === "kma" ? "weather" : family]: await this.status(family) }, { headers });
      } catch {
        return Response.json({}, { status: 503, headers });
      }
    }
    const target = readingTarget(url, Date.now());
    if (request.method !== "GET" || !target) return Response.json({ error: "Invalid reading" }, { status: 400 });
    try {
      const key = credential(this.env, target.family);
      if (!key) return failed(Date.now() + MINUTE);
      const slot = target.slot;
      let job = this.pending.get(slot);
      if (!job) {
        job = this.load(target, key).finally(() => this.pending.delete(slot));
        this.pending.set(slot, job);
      }
      const result = await job;
      if ("retryAt" in result) return failed(result.retryAt);
      const seconds = Math.floor(Math.min(target.ttl, result.expires - Date.now()) / 1000);
      if (seconds < 0 || !safe(result.text, key)) return failed(Date.now() + 1000);
      return new Response(result.text, { headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=" + seconds + ", must-revalidate",
        "X-Cache": result.cache,
        ...(target.family === "pharmacy" || target.family === "clinic"
          ? { "X-Fetched-At": new Date(result.expires - target.ttl).toISOString() }
          : {}),
        "X-Cache-Expires": String(Math.min(result.expires, Date.now() + target.ttl)),
      } });
    } catch {
      // Never fall back to an unmetered upstream call when storage fails.
      return failed(Date.now() + MINUTE);
    }
  }
}
