import { NextResponse } from "next/server";
import { emptyArrivals, getStationArrivals } from "@/lib/live/arrivals";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const stationId = url.searchParams.get("stationId") ?? "";
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const timetable = url.searchParams.get("only") === "timetable";
  const payload = await getStationArrivals(stationId, host, timetable).catch(() => emptyArrivals(stationId));
  // Journey lists are bundled, identical for all riders at this platform.
  // Never cache live predictions with the calendar or across KST midnight.
  const midnight = timetable && "schedule_date" in payload
    ? Date.parse(payload.schedule_date + "T00:00:00+09:00") + 86_400_000 : 0;
  const ttl = Math.min(3600, Math.floor((midnight - Date.now()) / 1000) - 1);
  const policy = ttl > 0 ? `public, max-age=${Math.min(ttl, 300)}, s-maxage=${ttl}, must-revalidate` : "no-store";
  return NextResponse.json(payload, { headers: { "Cache-Control": policy } });
}
