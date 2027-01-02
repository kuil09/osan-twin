import { createHash, timingSafeEqual } from "node:crypto";
import { overBudget, smallBody } from "@/lib/request-budget";
import { detailEvents, isUsageEvent, maxBatchBytes, parseUsageBatch, usageConsent, usageDetailConsent, type UsageEvent } from "@/lib/usage";

const counters = new Map<UsageEvent, number>();
let currentDay = "";
let prunedDay = "";
let pruning = false;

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
  const detail = headers.get("x-osan-consent") === usageDetailConsent;
  if (headers.get("sec-fetch-site") !== "same-origin" ||
      (origin && origin !== "null" && origin !== url.origin) ||
      (!detail && headers.get("x-osan-consent") !== usageConsent)) return reply(403);
  const length = Number(headers.get("content-length"));
  const max = detail ? maxBatchBytes : 12;
  if (url.search || url.hash || headers.has("cookie") || headers.has("referer") ||
      headers.has("content-encoding") || headers.get("content-type")?.split(";")[0] !== "text/plain" ||
      !Number.isInteger(length) || length < 1 || length > max) return reply(400);

  const body = await smallBody(request,max);
  if (!body || body.length !== length) return reply(400);
  const counts = detail ? parseUsageBatch(body) : null;
  if (detail ? !counts : !isUsageEvent(body)) return reply(400);

  const blocked = overBudget(request,"usage");
  if (blocked) return blocked;
  const now = Date.now();
  const day = new Date(now + 9 * 3600_000).toISOString().slice(0, 10);
  if (!process.env.DATABASE_URL?.trim()) {
    if (process.env.VERCEL_ENV === "production") return reply(503);
    // An extended histogram never goes into application logs.
    if (!detail && isUsageEvent(body)) aggregateLocally(day,body);
    return reply(204);
  }
  // Run the retention pass once per active process and KST day, in the
  // same statement as its increment. Failed writes do not mark it done.
  const prune = !pruning && day > prunedDay;
  if (prune) pruning = true;
  try {
    const { sql } = await import("@/lib/db");
    const cleanup = prune ? `with expired as (delete from usage_daily where day < $1::date - 89),
      expired_metrics as (delete from usage_metrics_daily where day < $1::date - 89) ` : "";
    if (counts) {
      // Stable lock order even when two histograms overlap. One round trip.
      await sql(cleanup + `insert into usage_metrics_daily(day,feature,total)
        select $1::date, feature, n from unnest($2::text[], $3::int[]) as batch(feature,n)
        order by feature
        on conflict(day,feature) do update set total=usage_metrics_daily.total + excluded.total`,
        [day,[...counts.keys()],[...counts.values()]]);
    } else {
      await sql(cleanup + `insert into usage_daily(day, feature, total) values ($1::date, $2, 1)
        on conflict(day, feature) do update set total = usage_daily.total + 1`,
        [day,body]);
    }
    if (prune) prunedDay = day;
    return reply(204);
  } catch {
    // No event-level logging or secondary delivery on failure.
    return reply(503);
  } finally {
    if (prune) pruning = false;
  }
}

// A read-only operator export. The server keeps only a verifier. No
// credential in links, client bundles, localStorage, report files or cookies.
export async function GET(request: Request) {
  const expected = process.env.OSAN_USAGE_REPORT_SHA256;
  const token = request.headers.get("authorization");
  if (process.env.VERCEL_ENV !== "production" || !expected || !/^[a-f0-9]{64}$/.test(expected) ||
      !token || !/^Bearer [a-f0-9]{64}$/.test(token) || new URL(request.url).search ||
      request.headers.has("origin") || request.headers.has("referer") || request.headers.has("cookie") ||
      !timingSafeEqual(createHash("sha256").update(token.slice(7)).digest(),Buffer.from(expected,"hex"))) {
    return reply(404);
  }
  const blocked = overBudget(request,"report");
  if (blocked) return blocked;
  if (!process.env.DATABASE_URL?.trim()) return reply(503);
  try {
    const { sql } = await import("@/lib/db");
    const generatedAt = new Date();
    const today = new Date(generatedAt.getTime()+9*3600_000).toISOString().slice(0,10);
    const rows = await sql(`select to_char(day, 'YYYY-MM-DD') as day, feature, sum(total)::int as total from (
        select day,feature,total from usage_daily where day between $1::date - 89 and $1::date
        union all
        select day,feature,total from usage_metrics_daily where day between $1::date - 89 and $1::date
      ) as all_counts where feature = any($2::text[]) group by day,feature order by day,feature`,
      [today,detailEvents]);
    const version = request.headers.get("x-osan-freshness");
    const health = version==="1" || version==="2"
      ? await import("@/lib/live/freshness").then(m=>m.freshness(version==="2")).catch(()=>undefined) : undefined;
    return Response.json({generatedAt,today,rows,freshness:health},{headers:{
      "Cache-Control":"private, no-store", "Vary":"Authorization, X-Osan-Freshness",
      "X-Robots-Tag":"noindex, nofollow","X-Content-Type-Options":"nosniff",
    }});
  } catch {
    return reply(503);
  }
}
