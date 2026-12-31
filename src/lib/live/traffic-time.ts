// Speeds use the oldest included link observation. Incidents use the time
// of the last successful check, since an older incident may still be active.
export const TRAFFIC_MAX_AGE = 10 * 60_000;

export function itsExpiresAt(timestamp: string | null | undefined, now = Date.now()) {
  if (!timestamp || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+-]\d\d:\d\d)$/.test(timestamp)) return 0;
  const stamp = Date.parse(timestamp);
  if (!Number.isFinite(stamp) || stamp > now) return 0;
  return stamp + TRAFFIC_MAX_AGE;
}

// Public GETs may share a short CDN entry. Never allow a browser cache,
// revalidation grace period, or the CDN TTL to extend an observation.
export function trafficCache(stamps: (string | null | undefined)[], now = Date.now()) {
  const safeSeconds = stamps.map(stamp => Math.floor((itsExpiresAt(stamp, now) - now) / 1000) - 1);
  const ttl = stamps.length ? Math.min(60, ...safeSeconds) : 30;
  return { "Cache-Control": ttl > 0 ? `public, max-age=0, s-maxage=${ttl}, must-revalidate` : "no-store" };
}
