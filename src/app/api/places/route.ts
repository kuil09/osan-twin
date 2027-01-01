import { after, NextResponse } from "next/server";
import { getOpenPlaces } from "@/lib/live/places";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const places = await getOpenPlaces(host, job => after(job));
  // All rows are public, but the derived open/closed flags can change
  // every KST minute. Never cache across that boundary or for URL variants.
  const ttl = Math.min(30, Math.floor((60_000 - Date.now() % 60_000) / 1000));
  const cacheable = !new URL(request.url).search && ttl > 0;
  return NextResponse.json(places, { headers: {
    "Cache-Control": cacheable ? `public, max-age=0, s-maxage=${ttl}, must-revalidate` : "no-store",
  } });
}
