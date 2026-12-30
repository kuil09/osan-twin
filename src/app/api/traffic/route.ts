import { NextResponse } from "next/server";
import { getItsTraffic, roadAverages } from "@/lib/live/its";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const traffic = await getItsTraffic(host).catch(() => null);
  const roads = traffic ? roadAverages(traffic.items) : [];
  return NextResponse.json({
    roads,
    fetchedAt: traffic?.fetchedAt ?? null,
    stale: traffic?.stale ?? false,
    unavailable: roads.length === 0,
  }, { headers: { "Cache-Control": "no-store" } });
}
