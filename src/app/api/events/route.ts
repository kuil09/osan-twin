import { NextResponse } from "next/server";
import { getCitizenEvents } from "@/lib/live/events";

export const dynamic = "force-dynamic";

export async function GET() {
  const payload = await getCitizenEvents();
  return NextResponse.json(payload);
}
