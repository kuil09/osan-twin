import { getOsanNotices } from "@/lib/osan-notices";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(await getOsanNotices(), {
    headers: { "Cache-Control": "public, max-age=60, s-maxage=1800" },
  });
}
