import { loadSearchData } from "@/lib/search-data";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json(await loadSearchData(), { headers: { "Cache-Control": "private, max-age=60" } });
}
