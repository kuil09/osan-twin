import { readReviewedFacilities } from "./facility-assignments";
import { legacyServiceLayers } from "./legacy-layers";
import { readDataJson, readDataText, type DataFile } from "../data";
import catalog from "../osan-catalog.json";
import { isDining, publicBuildingName } from "../public-exposure";

const key = (name: string) => name.replace(/\s+/g, "");
const listed = new Map<string, Set<string>>();
for (const [type, id] of [["indoor_playground", "15128240"], ["goodprice_store", "3082153"]]) {
  const rows = catalog.items.find(i => i.id === id)?.rows ?? [];
  listed.set(type, new Set(rows.filter(([name, detail]) =>
    !isDining({ name, category: detail.split(" · ")[0] })).map(([name]) => key(name))));
}

type Feature = { properties: { n: string; t: string } };
export async function readMapDataText(file: DataFile) {
  if (file === "stores.json") {
    const data = await readDataJson<{ rows: [string,string,number,number,string][]; count: number }>(file);
    data.rows = data.rows.filter(([, category]) => category !== "음식");
    data.count = data.rows.length;
    return JSON.stringify(data);
  }
  if (file === "facilities.geojson") {
    const data = await readReviewedFacilities();
    data.features = data.features.filter(({properties:{ n, t }}) => {
      if (legacyServiceLayers.has(t)) return false;
      const allow = listed.get(t);
      if (allow) return allow.has(key(n));
      return t !== "sports_facility" || !isDining({ name: n });
    });
    return JSON.stringify(data);
  }
  if (file === "buildings.geojson") {
    const data = await readDataJson<{features: Feature[]}>(file);
    for (const {properties: p} of data.features) if (p.n) p.n = publicBuildingName(p.n);
    return JSON.stringify(data);
  }
  return readDataText(file);
}
