import { NextResponse } from "next/server";
import { getBusFeed } from "@/lib/live/buses";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const routeId = url.searchParams.get("routeId") ?? undefined;
  const village = url.searchParams.get("village") === "1";
  const snapshot = url.searchParams.get("snapshot") === "1";
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const routeIds = (url.searchParams.get("routes") ?? "").split(",").map((item) => item.trim()).filter(Boolean).slice(0, 3);
  const feed = await getBusFeed({ routeId, village, routeIds: url.searchParams.has("routes") ? routeIds : undefined, snapshot, host });
  return NextResponse.json(feed, { headers: { "Cache-Control": "no-store" } });
}
