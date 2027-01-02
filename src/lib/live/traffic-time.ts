import type { RoadFeed } from "@/components/Traffic";

// Speeds use the oldest included link observation. Incidents use the time
// of the last successful check, since an older incident may still be active.
export const TRAFFIC_MAX_AGE = 10 * 60_000;

export function itsExpiresAt(timestamp: string | null | undefined, now = Date.now()) {
  if (typeof timestamp !== "string" || !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(timestamp)) return 0;
  const day = timestamp.slice(0, 10);
  const midnight = Date.parse(day);
  if (!Number.isFinite(midnight) || new Date(midnight).toISOString().slice(0, 10) !== day) return 0;
  const stamp = Date.parse(timestamp);
  if (!Number.isFinite(stamp) || stamp > now) return 0;
  return stamp + TRAFFIC_MAX_AGE;
}

// Do not wake every minute for an empty relay. One hour spans a normal ITS
// budget slot even in January and bounds the impact of a changed hold or clock.
// The server still respects a longer provider delay independently.
export const TRAFFIC_RECHECK_LIMIT = 60 * 60_000;
export function trafficRecheckAt(value: unknown, now = Date.now()) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > now
    ? Math.min(value, now + TRAFFIC_RECHECK_LIMIT) : undefined;
}

export function trafficPollBy(feed: RoadFeed, now = Date.now()) {
  // pollJson enforces the existing one-minute floor for a past deadline.
  if (feed.unavailable && feed.fetchedAt === null && !feed.roads.length)
    return trafficRecheckAt(feed.retryAt, now) ?? now;
  if (feed.unavailable || feed.stale || !feed.roads.length) return now;
  return Math.min(now + 180_000, itsExpiresAt(feed.fetchedAt, now) - 30_000);
}

// Public GETs may share a short CDN entry. Never allow a browser cache,
// revalidation grace period, or the CDN TTL to extend an observation.
export function trafficCache(stamps: (string | null | undefined)[], now = Date.now(), retryAt?: number) {
  const safeSeconds = stamps.map(stamp => Math.floor((itsExpiresAt(stamp, now) - now) / 1000) - 1);
  const emptyTtl = retryAt === undefined ? 30 : Math.min(30, Math.floor((retryAt - now) / 1000) - 1);
  const ttl = stamps.length ? Math.min(60, ...safeSeconds) : emptyTtl;
  return { "Cache-Control": ttl > 0 ? `public, max-age=0, s-maxage=${ttl}, must-revalidate` : "no-store" };
}
