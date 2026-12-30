import { NextResponse } from "next/server";
import { peekCache } from "@/lib/live/cache";
import { getKeyedFeeds, type FeedState } from "@/lib/live/keyed";

export const dynamic = "force-dynamic";

function waterFeed(feed: FeedState): FeedState {
  if (feed.id !== "hrfco_water" || feed.status === "needs_key") return feed;

  // 직접 연결한 관측소도 기존 피드 캐시에서만 복구한다.
  const fallback = feed.status === "error";
  const data = fallback ? peekCache<object>("feed:hrfco_water") : feed.data;
  if (!data || typeof data !== "object") return feed;
  return {
    ...feed,
    status: "active",
    note: undefined,
    data: { ...data, stale: fallback || ("stale" in data && data.stale === true) },
  };
}

export async function GET(request: Request) {
  const feeds = await getKeyedFeeds(new URL(request.url).searchParams.get("only") === "water");
  return NextResponse.json({
    generated_at_kst: new Date().toISOString(),
    feeds: feeds.map(waterFeed).map((feed) => ({
      id: feed.id,
      label: feed.label,
      connected: feed.connected,
      status: feed.status,
      refresh_cadence: feed.refresh_cadence,
      note: feed.note,
      data: feed.status === "active" ? feed.data : undefined,
    })),
  });
}
