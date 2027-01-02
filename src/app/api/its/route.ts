import { readDataJson } from "@/lib/data";
import { itsExpiresAt, trafficCache } from "@/lib/live/traffic-time";
import { cached } from "@/lib/live/cache";
import { NextResponse } from "next/server";
import { getItsEvents, getItsTraffic, slowRoads } from "@/lib/live/its";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
    const params = new URL(request.url).searchParams;
    const dong = params.get("dong");
    const onlyEvents = params.get("only") === "events";
    if (params.size !== Number(onlyEvents) + Number(dong !== null) ||
        (dong !== null && !/^[가-힣0-9]{1,10}동$/.test(dong))) {
      return new Response(null,{status:400,headers:{"Cache-Control":"no-store"}});
    }
    const [traffic, events] = await Promise.all([
      onlyEvents ? null : getItsTraffic(host).catch(() => null),
      getItsEvents(host).catch(() => null),
    ]);
    const roads = dong && traffic ? await cached("road-names-by-dong", 3600000, async () => {
      const data = await readDataJson<{ features: { properties: { d: string; n: string; st: string } }[] }>("roads.geojson");
      const names = new Map<string, Set<string>>();
      for (const { properties: { d, n, st } } of data.features) {
        if (!n || st !== "road") continue;
        if (!names.has(d)) names.set(d, new Set());
        names.get(d)!.add(n);
      }
      return names;
    }) : null;
    const local = dong ? roads?.get(dong) : null;
    // The other request, or reading road geometry, may have taken seconds.
    const now = Date.now();
    const currentEvents = events && !events.unavailable && !events.stale && itsExpiresAt(events.fetchedAt, now) > now;
    const headers = onlyEvents && !dong ? trafficCache(currentEvents ? [events.fetchedAt] : [], now) : { "Cache-Control": "no-store" };
    return NextResponse.json({
      traffic: traffic && !traffic.stale && itsExpiresAt(traffic.fetchedAt, now) > now
        ? {
            fetched_at: traffic.fetchedAt,
            stale: traffic.stale,
            slow: slowRoads(dong ? traffic.items.filter(item => local?.has(item.roadName?.trim() ?? "")) : traffic.items),
            source: "국가교통정보센터",
          }
        : null,
      // An empty observation clears a prior incident. Reserve null for outages.
      events: currentEvents
        ? { fetched_at: events.fetchedAt, stale: events.stale, items: events.items.map(item => ({
            road: String(item.roadName ?? "").trim(),
            message: String(item.message || item.eventDetailType || item.eventType || "").trim(),
            lat: Number(item.coordY), lon: Number(item.coordX),
          })).filter(item => item.message && item.lat && item.lon), source: "국가교통정보센터" }
        : null,
    }, { headers });
  } catch {
    return NextResponse.json({ traffic: null, events: null }, { headers: { "Cache-Control": "no-store" } });
  }
}
