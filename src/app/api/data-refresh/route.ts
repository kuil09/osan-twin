import { timingSafeEqual } from "node:crypto";

export const dynamic = "force-dynamic";
export const preferredRegion = "icn1";
export const maxDuration = 180;

const headers = {
  "Cache-Control":"private, no-store", "Vary":"Authorization",
  "X-Robots-Tag":"noindex, nofollow", "X-Content-Type-Options":"nosniff",
};

// Separate from the read-only report credential. No request parameters,
// client-selected URLs, callbacks, user data or on-demand refresh controls.
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  const token = request.headers.get("authorization");
  if (process.env.VERCEL_ENV !== "production" || process.env.VERCEL !== "1" ||
      !secret || !/^[a-f0-9]{64}$/.test(secret) || !token || !/^Bearer [a-f0-9]{64}$/.test(token) ||
      request.method !== "GET" || new URL(request.url).search ||
      request.headers.has("origin") || request.headers.has("referer") || request.headers.has("cookie") ||
      !timingSafeEqual(Buffer.from(token.slice(7)),Buffer.from(secret))) {
    return new Response(null,{status:404,headers});
  }
  try {
    if (!process.env.DATABASE_URL?.trim()) throw Error();
    const { dailyCheck } = await import("@/lib/live/daily-check");
    const result = await dailyCheck();
    if (result.state === "partial" || result.changed) console.warn("daily-data-check",result);
    return Response.json(result,{headers});
  } catch {
    console.error("daily-data-check unavailable");
    return Response.json({state:"error"},{status:503,headers});
  }
}
