import { NextResponse } from "next/server";
import { nearbyAround } from "@/lib/nearby";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const url = new URL(request.url);
  const lat = Number(url.searchParams.get("lat"));
  const lon = Number(url.searchParams.get("lon"));
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) {
    return NextResponse.json({ error: "위치가 없습니다." }, { status: 400 });
  }
  const dong = url.searchParams.get("dong") ?? "";
  const nearby = await nearbyAround(lat, lon, 900, dong);
  return NextResponse.json(nearby, { headers: { "Cache-Control": "no-store" } });
}
