import { NextResponse } from "next/server";
import { getLiveWeather } from "@/lib/live/openmeteo";

export const dynamic = "force-dynamic";

export async function GET() {
  const payload = await getLiveWeather();
  // Public city-wide data. Bound edge reuse; a failed estimate should not
  // delay recovery, and no cached response extends the source timestamps.
  const seconds = payload.weather.source === "snapshot" ? 60 : 300;
  return NextResponse.json(payload, { headers: {
    "Cache-Control": "public, max-age=0, must-revalidate",
    "CDN-Cache-Control": `public, s-maxage=${seconds}, must-revalidate`,
  } });
}
