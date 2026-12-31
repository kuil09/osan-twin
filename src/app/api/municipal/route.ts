import { facilities } from "@/lib/map/municipal";
import { parks, peacePark } from "@/lib/map/parks";

export const dynamic="force-static";

export function GET() {
  return Response.json({ facilities, parks: [...parks,peacePark] }, {
    headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" },
  });
}
