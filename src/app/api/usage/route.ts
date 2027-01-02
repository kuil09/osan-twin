import { isUsageEvent, usageConsent, type UsageEvent } from "@/lib/usage";

const counters = new Map<UsageEvent, number>();
let currentDay = "";
let prunedDay = "";
let pruning = false;
let period = 0;
let accepted = 0;

function reply(status: number) {
  return new Response(null, { status, headers: { "Cache-Control": "no-store" } });
}

// With no configured DB, log completed groups only. Unfinished groups are
// discarded at midnight, on cold starts or when the instance is evicted.
function aggregateLocally(day: string, feature: UsageEvent) {
  if (currentDay !== day) {
    currentDay = day;
    counters.clear();
  }
  const total = (counters.get(feature) ?? 0) + 1;
  if (total === 10) {
    console.info(JSON.stringify({ type: "usage.batch", day, feature, total }));
    counters.delete(feature);
  } else {
    counters.set(feature, total);
  }
}

export async function POST(request: Request) {
  const { headers } = request;
  const url = new URL(request.url);
  // A no-referrer POST may have a literal "null" Origin. Require browser
  // Fetch Metadata and a custom header (cross-origin calls need preflight).
  const origin = headers.get("origin");
  if (headers.get("sec-fetch-site") !== "same-origin" ||
      (origin && origin !== "null" && origin !== url.origin) ||
      headers.get("x-osan-consent") !== usageConsent) return reply(403);
  const length = Number(headers.get("content-length"));
  if (url.search || url.hash || headers.has("cookie") || headers.has("referer") ||
      headers.has("content-encoding") || headers.get("content-type")?.split(";")[0] !== "text/plain" ||
      !Number.isInteger(length) || length < 1 || length > 12) return reply(400);

  const feature = await request.text().catch(() => null);
  if (!isUsageEvent(feature) || feature.length !== length) return reply(400);

  // Coarse per-process write ceiling, never an IP or visitor rate-limit key.
  const now = Date.now();
  const minute = Math.floor(now / 60_000);
  if (period !== minute) { period = minute; accepted = 0; }
  if (++accepted > 600) return reply(429);
  const day = new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
  if (!process.env.DATABASE_URL?.trim()) {
    aggregateLocally(day, feature);
    return reply(204);
  }
  // Run the retention pass once per active process and KST day, in the
  // same statement as its increment. Failed writes do not mark it done.
  const prune = !pruning && day > prunedDay;
  if (prune) pruning = true;
  try {
    const { sql } = await import("@/lib/db");
    const cleanup = prune ? "with expired as (delete from usage_daily where day < $1::date - 89) " : "";
    await sql(
      cleanup + `insert into usage_daily(day, feature, total) values ($1::date, $2, 1)
       on conflict(day, feature) do update set total = usage_daily.total + 1`,
      [day, feature],
    );
    if (prune) prunedDay = day;
    return reply(204);
  } catch {
    // No event-level logging or secondary delivery on failure.
    return reply(503);
  } finally {
    if (prune) pruning = false;
  }
}
