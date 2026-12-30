import { NextResponse } from "next/server";
import { getStationArrivals } from "@/lib/live/arrivals";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const stationId = url.searchParams.get("stationId") ?? "";
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  try {
    const payload = await getStationArrivals(stationId, host);
    return NextResponse.json(payload, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ station_id: stationId, arrivals: [], checked_at: null, live: false }, { headers: { "Cache-Control": "no-store" } });
  }
}
