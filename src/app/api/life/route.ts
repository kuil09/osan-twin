import { after, NextResponse } from "next/server";
import { loadNeighborhood } from "@/lib/local-data";
import { prepareLocalNotices, kickLocalRefresh, refreshHealth, refreshedNotices } from "@/lib/live/local-refresh";

export const preferredRegion = "icn1";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  if (new URL(request.url).search) return NextResponse.json({error:"오산시 전체 생활 정보만 제공합니다."},
    {status:400,headers:{"Cache-Control":"no-store"}});
  after(kickLocalRefresh);
  await prepareLocalNotices();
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
