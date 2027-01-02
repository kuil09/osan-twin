import { NextResponse } from "next/server";
import { validReading, type Reading } from "@/lib/live/water-reading";
import { waterRetrySeconds } from "@/lib/live/water";
import { peekCache } from "@/lib/live/cache";
import { getKeyedFeeds, type FeedState } from "@/lib/live/keyed";

export const dynamic = "force-dynamic";
// Keep the official Korean sources close to the public relay. No database
// connection or personal location is required for these city-wide readings.
export const preferredRegion = "icn1";

function waterFeed(feed: FeedState): FeedState {
  if (feed.id !== "hrfco_water" || feed.status === "needs_key") return feed;

  // Recheck age on every request, including cached responses.
  const fallback = feed.status === "error";
  const data = validReading(fallback ? peekCache<Reading>("feed:hrfco_water") : feed.data as Reading);
  if (!data) return { ...feed, status:"error", data:undefined, note:feed.note || "최근 오산천 관측값이 없습니다" };
  return { ...feed, status:"active", note:undefined, data:{...data, stale:fallback || data.stale} };
}

export async function GET(request: Request) {
  const query = new URL(request.url).search;
  if (query && query !== "?only=water") return new Response(null, {status:400,headers:{"Cache-Control":"no-store"}});
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const feeds = await getKeyedFeeds(query === "?only=water", host);
  return NextResponse.json({
    generated_at_kst: new Date().toISOString(),
    feeds: feeds.map(waterFeed).map((feed) => ({
      id: feed.id,
      label: feed.label,
      connected: feed.connected,
      status: feed.status,
      refresh_cadence: feed.refresh_cadence,
      note: feed.note,
      retryAfterSeconds: feed.id === "hrfco_water" && feed.status !== "needs_key" ? waterRetrySeconds() || undefined : undefined,
      data: feed.status === "active" || feed.status === "partial" ? feed.data : undefined,
    })),
  }, { headers: { "Cache-Control": "no-store" } });
}
