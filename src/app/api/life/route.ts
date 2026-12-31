import { after, NextResponse } from "next/server";
import { loadNeighborhood } from "@/lib/local-data";
import { kickLocalRefresh, refreshHealth, refreshedNotices } from "@/lib/live/local-refresh";

export const dynamic = "force-dynamic";

export async function GET() {
  after(kickLocalRefresh);
  const data = await loadNeighborhood(undefined, refreshedNotices());
  return NextResponse.json(
    {
      today: data.today,
      events: data.events,
      refresh: refreshHealth(),
      programs: data.programs,
      waste: data.waste,
      roads: data.roads,
      businesses: data.businesses,
      places: data.places,
      changes: data.changes,
    },
    { headers: { "Cache-Control": "no-store" } },
  );
}
