import { NextResponse } from "next/server";
import { getLiveWeather } from "@/lib/live/openmeteo";

export const dynamic = "force-dynamic";

export async function GET() {
  const payload = await getLiveWeather();
  return NextResponse.json(payload);
}
