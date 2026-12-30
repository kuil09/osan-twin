import { NextResponse } from "next/server";
import { loadNeighborhood } from "@/lib/local-data";
import { kickLocalRefresh } from "@/lib/live/local-refresh";

export const dynamic = "force-dynamic";

export async function GET() {
  kickLocalRefresh();
  const data = await loadNeighborhood();
  return NextResponse.json(
    {
      today: data.today,
      events: data.events,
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
