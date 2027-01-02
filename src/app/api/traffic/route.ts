import { NextResponse } from "next/server";
import { getItsTraffic, roadAverages, trafficRetryAt } from "@/lib/live/its";
import { trafficCache } from "@/lib/live/traffic-time";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  // Never fan out a cache-busting URL to a provider.
  if (new URL(request.url).search) return new Response(null, {status:400,headers:{"Cache-Control":"no-store"}});
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const traffic = await getItsTraffic(host).catch(() => null);
  const roads = traffic && !traffic.stale ? roadAverages(traffic.items) : [];
  const now = Date.now();
  const retryAt = roads.length ? undefined : trafficRetryAt(host, now);
  return NextResponse.json({
    roads,
    fetchedAt: traffic?.fetchedAt ?? null,
    stale: traffic?.stale ?? false,
    unavailable: roads.length === 0,
    retryAt,
  }, { headers: trafficCache(traffic && roads.length ? [traffic.fetchedAt] : [], now, retryAt) });
}
