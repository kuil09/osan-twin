import districts from "./map/district-boundaries.json";
import { haversineM } from "./format";
import { pointInRing } from "./map/project";

export type Apartment = {
  name: string;
  address: string;
  dong: string;
  legal?: string;
  alias?: string;
  lat: number | null;
  lon: number | null;
  school?: number;
  clinic?: number;
  library?: number;
};

const areas = districts.features.flatMap(({ properties, geometry }) =>
  geometry.coordinates.map(polygon => ({
    dong: properties.name,
    rings: polygon.map(ring => ring.map(([x, z]) => ({ x, z }))),
  })),
);

export function homeDistrict(lon: number, lat: number): string {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return "";
  return areas.find(({ rings: [outer, ...holes] }) =>
    pointInRing(lon, lat, outer) && !holes.some(hole => pointInRing(lon, lat, hole)),
  )?.dong ?? "";
}

// These are representative points, not parcel outlines. Keep the match
// radius below half the closest pair of apartment points in the city data.
const matchRadius = 30;

export function homeCandidate({ lat, lon }: { lat: number; lon: number }, apartments: readonly Apartment[]) {
  const dong = homeDistrict(lon, lat);
  let nearest: Apartment | undefined;
  let distance = Infinity;
  if (dong) {
    for (const apt of apartments) {
      if (apt.lat == null || apt.lon == null) continue;
      const meters = haversineM(lat, lon, apt.lat, apt.lon);
      if (meters <= matchRadius && meters < distance && homeDistrict(apt.lon, apt.lat) === dong) {
        nearest = apt;
        distance = meters;
      }
    }
  }
  return {
    lat, lon, dong, inside: Boolean(dong),
    name: nearest?.name || (dong ? "선택한 위치" : "오산시 경계 밖"),
    address: nearest?.address || (dong ? "경기도 오산시" : ""),
    school: nearest?.school, clinic: nearest?.clinic, library: nearest?.library,
  };
}
