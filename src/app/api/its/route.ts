import { readDataJson } from "@/lib/data";
import { cached } from "@/lib/live/cache";
import { NextResponse } from "next/server";
import { getItsEvents, getItsTraffic, slowRoads } from "@/lib/live/its";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const host = request.headers.get("x-forwarded-host") || request.headers.get("host") || "";
    const dong = new URL(request.url).searchParams.get("dong");
    const [traffic, events] = await Promise.all([
      new URL(request.url).searchParams.get("only") === "events" ? null : getItsTraffic(host).catch(() => null),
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
    return NextResponse.json({
      traffic: traffic
        ? {
            fetched_at: traffic.fetchedAt,
            stale: traffic.stale,
            slow: slowRoads(dong ? traffic.items.filter(item => local?.has(item.roadName?.trim() ?? "")) : traffic.items),
            source: "국가교통정보센터",
          }
        : null,
      // An empty observation clears a prior incident. Reserve null for outages.
      events: events && !events.unavailable
        ? { fetched_at: events.fetchedAt, stale: events.stale, items: events.items.map(item => ({
            road: String(item.roadName ?? "").trim(),
            message: String(item.message || item.eventDetailType || item.eventType || "").trim(),
            lat: Number(item.coordY), lon: Number(item.coordX),
          })).filter(item => item.message && item.lat && item.lon), source: "국가교통정보센터" }
        : null,
    }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ traffic: null, events: null }, { headers: { "Cache-Control": "no-store" } });
  }
}
