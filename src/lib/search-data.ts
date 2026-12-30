import { lifeSearchText, loadNeighborhood } from "@/lib/local-data";
import { getSnapshotEvents } from "@/lib/live/events";
import { readDataJson } from "@/lib/data";

export async function loadSearchData() {
  const [facilities, stores, apts, welfare, events, life] = await Promise.all([
    readDataJson<{ features: Array<{ properties: Record<string, string> }> }>("facilities.geojson"),
    readDataJson<{ rows: Array<[string, string, number, number, string]> }>("stores.json"),
    readDataJson<{ complexes: Array<{ name: string; address: string; haengjeong_dong: string }> }>("apt_profiles.json"),
    readDataJson<{ programs: Array<{ id: string; title: string; ministry: string; summary: string }> }>("welfare.json"),
    getSnapshotEvents(),
    loadNeighborhood(),
  ]);

  const local = [
    ...life.events,
    ...life.programs,
    ...life.waste,
    ...life.roads,
    ...life.businesses,
    ...life.places,
    ...life.changes,
  ].map((item) => ({
    ...item,
    text: lifeSearchText(item),
  }));

  return {
    facilities: facilities.features.map((feature) => feature.properties),
    stores: stores.rows,
    apts: apts.complexes,
    welfare: welfare.programs,
    local,
    events: events.events.map((event) => ({
      title: event.title,
      category: event.category,
      url: event.sources[0]?.url ?? "",
      dongs: event.dongs,
    })),
  };
}

export type SearchData = Awaited<ReturnType<typeof loadSearchData>>;
