import { NextResponse } from "next/server";
import { getLiveWeather } from "@/lib/live/openmeteo";

export const dynamic = "force-dynamic";
// Keep the official Korean sources close to the public relay. No database
// connection or personal location is required for these city-wide readings.
export const preferredRegion = "icn1";

export async function GET(request: Request) {
  // Never fan out a cache-busting URL to a provider.
  if (new URL(request.url).search) return new Response(null, {status:400,headers:{"Cache-Control":"no-store"}});
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const payload = await getLiveWeather(host);
  // Public city-wide data. Bound edge reuse; a failed estimate should not
  // delay recovery, and no cached response extends the source timestamps.
  const seconds = payload.weather.source === "snapshot" ? 60 : 300;
  return NextResponse.json(payload, { headers: {
    "Cache-Control": "public, max-age=0, must-revalidate",
    "CDN-Cache-Control": `public, s-maxage=${seconds}, must-revalidate`,
  } });
}
