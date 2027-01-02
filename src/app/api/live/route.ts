import { nextKmaIssue } from "@/lib/live/kma";
import { mapWeatherExpiresAt } from "@/lib/weather-status";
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
  const nextIssue=nextKmaIssue("ncst");
  const payload = await getLiveWeather(host);
  // Public city-wide data. Bound edge reuse; a failed estimate should not
  // delay recovery, and no cached response extends the source timestamps.
  const now=Date.now();
  const stored=payload.weather.source==="snapshot";
  const validUntil=Math.min(nextIssue, stored?now+5*60_000:mapWeatherExpiresAt(payload.weather));
  const seconds=Math.max(0,Math.min(stored?60:300,Math.floor((validUntil-now)/1000)));
  return NextResponse.json({...payload,validUntil}, { headers: {
    "Cache-Control": "public, max-age=0, must-revalidate",
    "CDN-Cache-Control": `public, s-maxage=${seconds}, must-revalidate`,
  } });
}
