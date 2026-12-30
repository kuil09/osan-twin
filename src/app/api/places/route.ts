import { NextResponse } from "next/server";
import { getOpenPlaces } from "@/lib/live/places";

export const dynamic = "force-dynamic";

export async function GET() {
  const places = await getOpenPlaces();
  return NextResponse.json(places, { headers: { "Cache-Control": "no-store" } });
}
