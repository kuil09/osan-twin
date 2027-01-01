import { NextResponse } from "next/server";
import { readReviewedFacilities } from "@/lib/map/facility-assignments";
import { readDataJson } from "@/lib/data";
import { haversineM } from "@/lib/format";
import { neighborhoodPoints, type Feature, type Events } from "@/lib/map/neighborhood-points";
import { verifiedServices } from "@/lib/map/service-facilities";
import parking from "@/lib/map/parking.json";

export const dynamic = "force-dynamic";

const categories = [
  ["parking_lot", "공영주차장"], ["urban_park", "공원"], ["public_toilet", "공중화장실"],
  ["library", "도서관"], ["ev_charger", "전기차 충전소"], ["childcare", "어린이집"],
  ["indoor_playground", "실내 놀이시설"], ["sports_facility", "체육시설"], ["heat_shelter", "무더위쉼터"],
] as const;

async function loadFacilities() {
  const [{ features }, events] = await Promise.all([
    readReviewedFacilities(),
    readDataJson<Events>("events.json"),
  ]);
  const selected = features.filter(({ properties: p }) =>
    p.t !== "parking_lot" && categories.some(([key]) => key === p.t));
  const grouped = new Map<string, Feature[]>();
  for (const { geometry, properties } of [...neighborhoodPoints(selected, events), ...verifiedServices(events.verified_services.libraries)]) {
    const entries = grouped.get(properties.t) ?? [];
    entries.push({ geometry, properties });
    grouped.set(properties.t, entries);
  }
  return grouped;
}

// Only immutable public facility data is shared. Never cache a user's distances.
let facilities: Awaited<ReturnType<typeof loadFacilities>> | undefined;

export async function GET(request: Request) {
  return responseFor(new URL(request.url).searchParams);
}

// Keep residential coordinates out of URLs, referrers and ordinary access logs.
export async function POST(request: Request) {
  if (request.headers.get("content-type")?.split(";")[0] !== "application/x-www-form-urlencoded" ||
      Number(request.headers.get("content-length")) > 128) return new Response(null,{status:400});
  const body = await request.text();
  if (body.length > 128) return new Response(null,{status:400});
  return responseFor(new URLSearchParams(body));
}

async function responseFor(query: URLSearchParams) {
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
        representative: properties.representative, note: properties.note,
      };
    });
    return { key, label, items: items.sort((a, b) => a.distance - b.distance).slice(0, 5) };
  });
  return NextResponse.json({ groups }, { headers: { "Cache-Control": "private, no-store" } });
}
