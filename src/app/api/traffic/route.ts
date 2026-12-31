import { NextResponse } from "next/server";
import { getItsTraffic, roadAverages } from "@/lib/live/its";
import { trafficCache } from "@/lib/live/traffic-time";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const traffic = await getItsTraffic(host).catch(() => null);
  const roads = traffic && !traffic.stale ? roadAverages(traffic.items) : [];
  return NextResponse.json({
    roads,
    fetchedAt: traffic?.fetchedAt ?? null,
    stale: traffic?.stale ?? false,
    unavailable: roads.length === 0,
  }, { headers: trafficCache(traffic && roads.length ? [traffic.fetchedAt] : []) });
}
