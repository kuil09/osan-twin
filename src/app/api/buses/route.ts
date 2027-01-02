import { overBudget } from "@/lib/request-budget";
import { NextResponse } from "next/server";
import { getBusFeed } from "@/lib/live/buses";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const params = url.searchParams;
  const routeId = params.get("routeId") ?? undefined;
  const village = params.get("village") === "1";
  const snapshot = params.get("snapshot") === "1";
  const routeIds = params.get("routes")?.split(",");
  const selectors = Number(routeId !== undefined) + Number(village) + Number(!!routeIds);
  // Do not silently turn an invalid scope into a full default refresh.
  if (params.size !== selectors + Number(snapshot) || selectors > 1 ||
      (routeId !== undefined && !/^(?:GGB)?\d{6,12}$/.test(routeId)) ||
      (routeIds && (routeIds.length > 3 || new Set(routeIds).size !== routeIds.length ||
        routeIds.some(id => !/^GGB\d{6,12}$/.test(id))))) {
    return new Response(null, {status:400,headers:{"Cache-Control":"no-store"}});
  }
  const blocked = overBudget(request,"buses");
  if (blocked) return blocked;
  const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
  const feed = await getBusFeed({ routeId, village, routeIds, snapshot, host });
  return NextResponse.json(feed, { headers: { "Cache-Control": "no-store" } });
}
