import { SearchView } from "@/components/SearchView";
import { lifeSearchText, loadNeighborhood } from "@/lib/local-data";
import { getSnapshotEvents } from "@/lib/live/events";
import { readDataJson } from "@/lib/data";

export const dynamic = "force-dynamic";

export default async function SearchPage() {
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
    id: item.id,
    kind: item.kind,
    title: item.title,
    summary: item.summary,
    source: item.source,
    url: item.url,
    deadline: item.deadline,
    lat: item.lat,
    text: lifeSearchText(item),
    positions: item.positions,
  }));

  return (
    <SearchView
      facilities={facilities.features.map((feature) => feature.properties)}
      stores={stores.rows}
      apts={apts.complexes}
      welfare={welfare.programs}
      local={local}
      events={events.events.map((event) => ({
        title: event.title,
        category: event.category,
        url: event.sources[0]?.url ?? "",
        dongs: event.dongs,
      }))}
    />
  );
}
