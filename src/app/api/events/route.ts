import { publicationHeaders } from "@/lib/live/publisher-cache";
import { NextResponse } from "next/server";
import { getCitizenEvents } from "@/lib/live/events";

export const dynamic = "force-dynamic";

export async function GET(request:Request) {
  if (new URL(request.url).search) return new Response(null,{status:400,headers:{"Cache-Control":"no-store"}});
  const payload = await getCitizenEvents();
  return NextResponse.json(payload,{headers:publicationHeaders(payload.validUntil??0,payload.partial)});
}
