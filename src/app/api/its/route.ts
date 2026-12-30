import { NextResponse } from "next/server";
import { getItsEvents, getItsTraffic, slowRoads } from "@/lib/live/its";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const traffic = await getItsTraffic();
    const events = await getItsEvents();
    return NextResponse.json({
      traffic: traffic
        ? {
            fetched_at: traffic.fetchedAt,
            stale: traffic.stale,
            slow: slowRoads(traffic.items),
            source: "국가교통정보센터",
          }
        : null,
      events: events && !events.unavailable && events.items.length
        ? { fetched_at: events.fetchedAt, items: events.items.slice(0, 12), source: "국가교통정보센터" }
        : null,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ traffic: null, events: null }, { headers: { "Cache-Control": "no-store" } });
  }
}
