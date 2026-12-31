import { NextResponse } from "next/server";
import { homeDistrict } from "@/lib/home-candidate";
import { nearbyAround } from "@/lib/nearby";

export const dynamic = "force-dynamic";

function coordinate(params: URLSearchParams, key: "lat" | "lon") {
  const values = params.getAll(key);
  if (values.length !== 1 || !/^[+-]?\d+(?:\.\d+)?$/.test(values[0].trim())) return NaN;
  return Number(values[0]);
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const lat = coordinate(searchParams, "lat");
  const lon = coordinate(searchParams, "lon");
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return NextResponse.json({ error: "위도와 경도를 올바르게 입력해 주세요." }, { status: 400 });
  }
  // Older saved homes can include the pilot apartment's district.
  const dong = homeDistrict(lon, lat);
  if (!dong) return NextResponse.json({ error: "오산시 안의 위치를 선택해 주세요." }, { status: 400 });
  const nearby = await nearbyAround(lat, lon, 900, dong);
  return NextResponse.json(nearby, { headers: { "Cache-Control": "no-store" } });
}
