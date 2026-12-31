import { NextResponse } from "next/server";
import { readDataJson } from "@/lib/data";
import { haversineM } from "@/lib/format";
import parking from "@/lib/map/parking.json";

export const dynamic = "force-dynamic";

const categories = [
  ["parking_lot", "공영주차장"], ["urban_park", "공원"], ["public_toilet", "공중화장실"],
  ["library", "도서관"], ["ev_charger", "전기차 충전소"], ["childcare", "어린이집"],
  ["indoor_playground", "실내 놀이시설"], ["sports_facility", "체육시설"], ["heat_shelter", "무더위쉼터"],
] as const;

type Feature = {
  geometry: { type: string; coordinates: number[] };
  properties: { n: string; t: string; addr?: string; hd?: string; prec: string; reference_date?: string };
};

async function loadFacilities() {
  const { features } = await readDataJson<{ features: Feature[] }>("facilities.geojson");
  const grouped = new Map<string, Feature[]>();
  for (const { geometry, properties } of features) {
    if (geometry.type !== "Point" || !properties.n || properties.prec !== "exact") continue;
    const [lon, lat] = geometry.coordinates;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    if (properties.t === "parking_lot") continue; // Newer operator inventory below.
    if (!categories.some(([key]) => key === properties.t)) continue;
    const entries = grouped.get(properties.t) ?? [];
    entries.push({ geometry, properties });
    grouped.set(properties.t, entries);
  }
  return grouped;
}

// Only immutable public facility data is shared. Never cache a user's distances.
let facilities: Awaited<ReturnType<typeof loadFacilities>> | undefined;

export async function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  const lat = Number(query.get("lat")?.trim() || NaN);
  const lon = Number(query.get("lon")?.trim() || NaN);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return NextResponse.json({ error: "위치를 확인해 주세요." }, { status: 400 });
  }

  const records = facilities ??= await loadFacilities();
  const groups = categories.map(([key, label]) => {
    const items = key === "parking_lot" ? parking.rows.map(({ referenceDate, ...lot }) => ({
      ...lot,
      distance: Math.round(haversineM(lat, lon, lot.lat, lot.lon)),
      reference_date: referenceDate || null,
    })) : (records.get(key) ?? []).map(({ properties, geometry }) => {
      const [destLon, destLat] = geometry.coordinates;
      return {
        name: properties.n.trim(),
        address: properties.addr?.trim().replace(/\s+/g, " ") || properties.hd || "",
        lat: destLat, lon: destLon,
        distance: Math.round(haversineM(lat, lon, destLat, destLon)),
        reference_date: properties.reference_date || null,
      };
    });
    return { key, label, items: items.sort((a, b) => a.distance - b.distance).slice(0, 5) };
  });
  return NextResponse.json({ groups }, { headers: { "Cache-Control": "private, no-store" } });
}
