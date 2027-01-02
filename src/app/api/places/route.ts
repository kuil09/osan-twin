import { after, NextResponse } from "next/server";
import { getOpenPlaces } from "@/lib/live/places";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  // Never fan out a cache-busting URL to a provider.
  if (new URL(request.url).search) return new Response(null, {status:400,headers:{"Cache-Control":"no-store"}});
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const places = await getOpenPlaces(host, job => after(job));
  // All rows are public, but the derived open/closed flags can change
  // every KST minute. Never cache across that boundary or for URL variants.
  const ttl = Math.min(30, Math.floor((60_000 - Date.now() % 60_000) / 1000));
  const cacheable = ttl > 0;
  return NextResponse.json(places, { headers: {
    "Cache-Control": cacheable ? `public, max-age=0, s-maxage=${ttl}, must-revalidate` : "no-store",
  } });
}
