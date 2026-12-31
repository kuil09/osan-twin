import snapshot from "@/lib/live/boarding-index.json";
import { loadBoardingStops } from "@/lib/boarding-stops";

// One public snapshot per deployment. No home coordinates or live predictions.
export const dynamic = "force-static";

export async function GET() {
  const data = await loadBoardingStops();
  const other_stops = snapshot.collected_at === data.collected_at ? snapshot.other_stops : [];
  return Response.json({ ...data, other_stops }, {
    headers: { "Cache-Control": "public, max-age=3600" },
  });
}
