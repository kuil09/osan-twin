import { NextResponse } from "next/server";
import { emptyArrivals, getStationArrivals } from "@/lib/live/arrivals";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const stationId = url.searchParams.get("stationId") ?? "";
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const payload = await getStationArrivals(stationId, host, url.searchParams.get("only") === "timetable").catch(() => emptyArrivals(stationId));
  return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
}
