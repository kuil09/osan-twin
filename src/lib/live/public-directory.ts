import { gzipSync, gunzipSync } from "node:zlib";
import { cached } from "@/lib/live/cache";

const HOUR = 3600_000;
// Only the final public projections for these city-wide directories may be
// stored here. Never pass a key, a source page, a search term or a home.
const limits = {
  jobs: { success: 6, retry: 2 },
  pay: { success: 24, retry: 8 },
  academies: { success: 12, retry: 4 },
} as const;
type Directory = keyof typeof limits;
type Entry = { day: string; expires: number; body?: string };
const MAX_BYTES = 2_000_000;

function encode<T>(value: T) {
  const bytes = Buffer.from(JSON.stringify(value));
  if (bytes.length > MAX_BYTES) throw Error("Public directory too large");
  return gzipSync(bytes, {level: 2}).toString("base64");
}

function decode<T>(raw: string, day: string): T | null {
  const item = JSON.parse(raw) as Entry;
  if (item.day !== day || !item.body || item.body.length > MAX_BYTES || item.expires <= Date.now()) return null;
  const bytes = gunzipSync(Buffer.from(item.body, "base64"), { maxOutputLength: MAX_BYTES });
  return JSON.parse(bytes.toString()) as T;
}

// A single application process losing its in-memory cache must not restart
// a multi-page scan. A reluctant provider costs at most one attempt per
// retry window, including across concurrent deployments. No DB means no
// unmetered production reads. Per-request origin reservations still apply.
async function shared<T>(name: Directory, day: string, load: () => Promise<T>, partial?: (data: T) => boolean) {
  if (!process.env.DATABASE_URL?.trim()) return null;
  const { sql } = await import("@/lib/db");
  const id = "public-directory-v1-" + name;
  const now = Date.now();
  const budget = limits[name];
  const retry = now + HOUR * budget.retry;
  // Reserve before the scan. A timed-out owner cannot overwrite the next
  // day's result, even on a slow connection at the KST midnight boundary.
  const owner = await sql(`insert into local_refresh as previous (id,payload,updated_at)
     select $1, $2, now() where (now() at time zone 'Asia/Seoul')::date = $3::text::date
     on conflict (id) do update set payload = excluded.payload, updated_at = excluded.updated_at
      where (previous.payload::jsonb->>'day') < $3::text or
        ((previous.payload::jsonb->>'day') = $3::text and
         (previous.payload::jsonb->>'expires')::bigint <= $4::bigint)
     returning id`, [id, JSON.stringify({ day, expires: retry }), day, now]);
  if (!owner.length) {
    const [saved] = await sql<{payload:string}>("select payload from local_refresh where id=$1", [id]);
    return saved ? decode<T>(saved.payload, day) : null;
  }
  const value = await load();
  const expires = partial?.(value) ? retry : now + budget.success * HOUR;
  const result: Entry = { day, expires, body: encode(value) };
  await sql(`update local_refresh set payload=$2, updated_at=now()
     where id=$1 and (payload::jsonb->>'day') = $3 and
       (payload::jsonb->>'expires')::bigint = $4::bigint`,
  [id, JSON.stringify(result), day, retry]);
  return value;
}

export function directoryRead<T>(name: Directory, day: string, load: () => Promise<T>, partial?: (data:T) => boolean) {
  if (process.env.VERCEL_ENV !== "production") {
    // A preview may inherit settings. Keep it on its reviewed snapshot.
    if (process.env.VERCEL_ENV === "preview" || process.env.VERCEL === "1") return Promise.resolve(null);
    // Job sources already share their own local cache independently.
    return name === "jobs" ? load() : cached("directory-local:"+name+":"+day, limits[name].success * HOUR, load);
  }
  return cached("directory:" + name + ":" + day, 60_000, () => shared(name, day, load, partial));
}

// Serve a dated, reviewed snapshot quickly when a refresh is slow. Keep a
// single refresh alive after sending the response instead of abandoning the
// work and starting another scan on the next tap.
export async function withinDirectoryDeadline<T>(request: Promise<T>, reviewed: boolean): Promise<T | null> {
  const task = request.catch(() => null);
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = Symbol("deadline");
  try {
    const deadline = new Promise<typeof timeout>(resolve => {
      timer = setTimeout(() => resolve(timeout), reviewed ? 650 : 6500);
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
