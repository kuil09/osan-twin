// Server only. The review refers to the original FeatureCollection order. The prebuild
// audit binds it to the complete, unfiltered file, address book and district geometry.
import { readDataJson } from "@/lib/data";
import { legacyServiceLayers } from "@/lib/map/legacy-layers";
import type { Feature } from "./neighborhood-points";
import review from "./facility-review.json";

export type ReviewedFeature = Feature & {
  properties: {
    hd_source?: string;
    boundary_dong?: string;
    point_source?: string;
    point_reference?: string;
    point_checked?: string;
  };
};

type Source = { type: "FeatureCollection"; features: ReviewedFeature[] };

export function resolveFacilityReview(data: Source): Source {
  if (data.features.length !== review.total) throw new Error("시설 원장의 행 수가 바뀌었습니다.");
  const features = data.features.slice();
  for (const { index, kind, dong, point, source, boundaryDong } of review.changes) {
    const f = data.features[index];
    if (f?.properties.t !== kind) throw new Error("시설 원장의 순서가 바뀌었습니다.");
    const next: ReviewedFeature = {
      ...f,
      properties: {
        ...f.properties, hd: dong, hd_source: "juso-" + review.addressBook.month,
        ...(boundaryDong ? { boundary_dong: boundaryDong } : {}),
      },
    };
    if (point && source) {
      next.geometry = { ...f.geometry, coordinates: [...point] };
      Object.assign(next.properties, {
        cs: source, prec: "address_point", representative: "도로명주소 대표점",
        point_source: source === "gg_factory" ? "15057023" : "home-addresses",
        point_checked: review.checkedOn,
        ...(source === "gg_factory" ? { point_reference: review.companies.reference } : {}),
      });
    }
    features[index] = next;
  }
  return { ...data, features };
}

export async function readReviewedFacilities() {
  return resolveFacilityReview(await readDataJson<Source>("facilities.geojson"));
}

/** Count original register entries, before the map's display-only commercial exclusions. */
export function facilityCounts(features: ReviewedFeature[], dong: string) {
  const counts = new Map<string, number>();
  for (const {properties: p} of features) {
    // OSM kindergarten tags also include child care and anonymous buildings.
    if (p.hd !== dong || legacyServiceLayers.has(p.t) || p.t === "kindergarten") continue;
    counts.set(p.t, (counts.get(p.t) ?? 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => b[1] - a[1]);
}
