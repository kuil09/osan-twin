import { gzipSync, gunzipSync } from "node:zlib";
import { cached } from "@/lib/live/cache";

const HOUR = 3600_000;
// Only the final public projections for these city-wide directories may be
// stored here. Never pass a key, a source page, a search term or a home.
const limits = {
  jobs: { success: 6, retry: 2 },
  pay: { success: 24, retry: 8 },
  academies: { success: 12, retry: 4 },
  benefits: { success: 12, retry: 4 },
} as const;
type Directory = keyof typeof limits;
// Only identifiers already in the reviewed public jobs file may be omitted.
// The exclusion list is tied to that edition and survives a failed rescan.
export type JobReview = { edition:string; excluded:string[] };
type Entry = {
  jobReview?: JobReview;
  day: string; expires: number; body?: string;
  // Absent on legacy v1 rows, where expires also represented a reservation.
  status?: "refreshing" | "ok" | "partial" | "error";
  attemptedAt?: number; successAt?: number; retryAt?: number; count?: number;
  partialBody?: string; partialExpires?: number; partialCount?: number;
  reason?: "incomplete" | "quota" | "denied" | "unavailable" | "timeout" | "capacity" | "load";
};
type Row = { payload: string; saved: string };
const MAX_BYTES = 2_000_000;

class CapacityError extends Error {}
function encode<T>(value: T) {
  const bytes = Buffer.from(JSON.stringify(value));
  if (bytes.length > MAX_BYTES) throw new CapacityError();
  const body = gzipSync(bytes, {level: 2}).toString("base64");
  if (body.length > MAX_BYTES) throw new CapacityError();
  return body;
}

function decode<T>(body: string): T {
  if (typeof body !== "string" || body.length > MAX_BYTES) throw new CapacityError();
  const bytes = gunzipSync(Buffer.from(body, "base64"), { maxOutputLength: MAX_BYTES });
  return JSON.parse(bytes.toString()) as T;
}

function reason(error: unknown): Entry["reason"] {
  if (error instanceof CapacityError) return "capacity";
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) return "timeout";
  const code = (error as {reason?:unknown} | null)?.reason;
  return code === "quota" || code === "denied" || code === "unavailable" ? code : "load";
}

function count(value: unknown) {
  // A regional job list can also contain an editorial supplement. The
  // operator's received count describes only verified, distinct API items.
  const received=(value as {jobaba?:{received?:number}} | null)?.jobaba?.received;
  if (typeof received==="number" && Number.isSafeInteger(received) && received>=0) return received;
  const items = (value as {items?:unknown} | null)?.items;
  return Array.isArray(items) ? items.length : 0;
}

// Tie a public response to the original SQL expiry on cache hits and misses.
// The private lease and failure diagnostics stay out of the response body.
const expiries=new WeakMap<object,number>();
export function directoryExpiry(value:object) {
  return expiries.get(value) ?? Infinity;
}
function usable<T>(value:T,until:number) {
  if(Date.now()>=until) return null;
  if(value && typeof value==="object") expiries.set(value,until);
  return value;
}

type Local = { day: string; until: number; pending: Promise<unknown>; jobReview?:JobReview; reviewRead?:boolean; failedUntil?:number };
const recent = new Map<Directory, Local>();

export function currentJobReview(day?:string) {
  const state=recent.get("jobs");
  return state?.reviewRead && (!day || state.day===day) ? state.jobReview : undefined;
}

// A reviewed response is constructed outside shared(), so it has no body
// in the WeakMap. Bound it by the failure retry, even on cold SQL hits.
// While publication is pending, allow the UI to see the result within a minute.
export function fallbackExpiry(name:Directory, day:string, now:number) {
  const state=recent.get(name);
  if (!state || state.day!==day) return Infinity;
  return state.failedUntil ?? now+60_000;
}

async function shared<T>(name: Directory, state: Local, midnight: number, load: () => Promise<T>, partial?: (data: T) => boolean) {
  const { sql } = await import("@/lib/db");
  const { day } = state;
  const id = "public-directory-v1-" + name;
  const incomplete = (value: T) => (name === "jobs" && (value as {partial?: unknown} | null)?.partial === true) ||
    partial?.(value);
  // A normal hit needs just one read. Never queue a write on the hot row.
  async function read(): Promise<Entry | undefined> {
    const [row] = await sql<Row>(`select payload, floor(extract(epoch from updated_at)*1000)::bigint as saved
        from local_refresh where id=$1`, [id]);
    if (!row) {
      state.reviewRead=true;
      return;
    }
    const item = JSON.parse(row.payload) as Entry;
    if (item.day > day) return;
    if (state.jobReview && item.jobReview?.edition===state.jobReview.edition) {
      const excluded=item.jobReview.excluded;
      if (!Array.isArray(excluded) || excluded.some(id=>typeof id!=="string")) throw Error("Invalid job review");
      state.jobReview.excluded=excluded;
    }
    state.reviewRead=true;
    if (!item.status && item.body && (item.day !== day || item.expires <= Date.now())) {
      // Legacy jobs used body for partial results too. Inspect only at
      // renewal so a normal hit still needs just one decompression.
      let old: T;
      try { old = decode<T>(item.body); } catch { return; }
      if (incomplete(old)) return;
      item.successAt = Number(row.saved);
      item.count = count(old);
    }
    // A failed first scan today may report the last complete publication.
    // Do not copy the prior day's rows, item count or retry window.
    if (item.day !== day) return { day, expires: 0, successAt: item.successAt ?? 0 };
    return item;
  }
  function current(item?: Entry) {
    const now = Date.now();
    state.until = 0; // A concurrent owner may publish immediately after this read.
    if (!item || now >= midnight) return null;
    if (item.status === "error") {
      state.failedUntil = item.retryAt;
      state.until = Math.min(midnight, item.retryAt ?? 0, now + 60_000);
      return null;
    }
    if (item.status === "refreshing") return null;
    const limited = item.status === "partial";
    const body = limited ? item.partialBody : item.body;
    const until = Math.min(midnight, limited ? item.partialExpires ?? 0 : item.expires);
    if (!body || !(until > now)) return null;
    const value = decode<T>(body);
    state.until = Math.min(until, now + 60_000);
    return usable(value,until);
  }

  const previous = await read();
  const now = Date.now();
  if (now >= midnight || (previous && Math.max(previous.expires, previous.retryAt ?? 0) > now)) {
    return current(previous);
  }
  // Never replace the last complete result with an empty lease. The entire
  // retry window is reserved before I/O, including if the owner is killed.
  const budget = limits[name];
  const retryAt = Math.min(midnight, now + HOUR * budget.retry);
  const lease: Entry = {
    day, status: "refreshing", attemptedAt: now, retryAt, jobReview:state.jobReview,
    body: previous?.body, expires: previous?.body ? previous.expires : 0,
    successAt: previous?.successAt ?? 0, count: previous?.count ?? 0,
  };
  const owner = await sql(`insert into local_refresh as previous (id,payload,updated_at)
     select $1, $2, now() where (now() at time zone 'Asia/Seoul')::date = $3::text::date
     on conflict (id) do update set payload = excluded.payload, updated_at = excluded.updated_at
      where (previous.payload::jsonb->>'day') < $3::text or
        ((previous.payload::jsonb->>'day') = $3::text and
         greatest((previous.payload::jsonb->>'expires')::bigint,
                  (previous.payload::jsonb->>'retryAt')::bigint) <= $4::bigint)
     returning id`, [id, JSON.stringify(lease), day, now]);
  if (!owner.length) return current(await read());
  state.until = retryAt;
  if (Date.now() >= retryAt) return null;

  async function publish(entry: Entry) {
    if (Date.now() >= retryAt) return false;
    const rows = await sql(`update local_refresh set payload=$2, updated_at=now()
       where id=$1 and (payload::jsonb->>'day') = $3::text
         and (payload::jsonb->>'status') = 'refreshing'
         and (payload::jsonb->>'attemptedAt')::bigint = $4::bigint
         and (now() at time zone 'Asia/Seoul')::date = $3::text::date
       returning id`, [id, JSON.stringify(entry), day, now]);
    return rows.length > 0;
  }

  let value: T, result: Entry;
  try {
    value = await load();
    const body = encode(value);
    result = incomplete(value)
      ? { ...lease, status: "partial", reason: "incomplete", partialBody: body,
          partialExpires: retryAt, partialCount: count(value) }
      : { day, jobReview:state.jobReview, status: "ok", attemptedAt: now, successAt: Date.now(), retryAt: 0,
          expires: Math.min(midnight, now + budget.success * HOUR), body, count: count(value) };
  } catch (error) {
    if (!await publish({ ...lease, status: "error", reason: reason(error) })) return current(await read());
    state.failedUntil = retryAt;
    throw Error("Public directory unavailable");
  }
  if (!await publish(result)) return current(await read());
  const until = result.partialExpires ?? result.expires;
  state.until = Math.min(until, Date.now() + 60_000);
  return usable(value,until);
}

export function directoryRead<T>(name: Directory, day: string, load: () => Promise<T>, partial?: (data:T) => boolean, jobReview?:JobReview): Promise<T | null> {
  if (process.env.VERCEL_ENV !== "production") {
    // A preview may inherit settings. Keep it on its reviewed snapshot.
    if (process.env.VERCEL_ENV === "preview" || process.env.VERCEL === "1") return Promise.resolve(null);
    // Job sources already share their own local cache independently.
    return name === "jobs" ? load() : cached("directory-local:"+name+":"+day, limits[name].success * HOUR, load);
  }
  const now = Date.now(), start = Date.parse(day + "T00:00:00+09:00");
  const midnight = start + 24 * HOUR;
  if (!process.env.DATABASE_URL?.trim() || !(now >= start && now < midnight)) return Promise.resolve(null);
  const hit = recent.get(name);
  if (hit && hit.day === day && hit.until > now) return hit.pending as Promise<T | null>;
  // One in-flight scan per process, then at most 60s of positive cache, never
  // beyond the original expiry. A rejected DB operation has a short cooldown.
  const state: Local = { day, until: midnight, pending: Promise.resolve(null) };
  if (name==="jobs" && jobReview) {
    const previous=hit?.jobReview;
    if (previous?.edition===jobReview.edition) jobReview.excluded=previous.excluded;
    state.jobReview=jobReview;
  }
  const task = shared(name, state, midnight, load, partial).catch(() => {
    state.until = Math.min(midnight, Date.now() + 10_000);
    throw Error("Public directory unavailable");
  });
  state.pending = task;
  recent.set(name, state);
  return task;
}

// Leave time for a cold connection to read an already populated shared cache.
// A slow scan continues after the response instead of restarting on the next tap.
export async function withinDirectoryDeadline<T>(request: Promise<T>, reviewed: boolean): Promise<T | null> {
  const task = request.catch(() => null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = Symbol("deadline");
  try {
    const deadline = new Promise<typeof timeout>(resolve => {
      timer = setTimeout(() => resolve(timeout), reviewed ? 3500 : 6500);
    });
    const value = await Promise.race([task, deadline]);
    if (value !== timeout) return value;
    const { after } = await import("next/server");
    after(async () => { await task; });
    return null;
  } finally {
    clearTimeout(timer);
  }
}
