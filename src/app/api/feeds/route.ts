import { NextResponse } from "next/server";
import { getKeyedFeeds } from "@/lib/live/keyed";

export const dynamic = "force-dynamic";

export async function GET() {
  const feeds = await getKeyedFeeds();
  return NextResponse.json({
    generated_at_kst: new Date().toISOString(),
    feeds: feeds.map((feed) => ({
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
