import { readSafety } from "@/lib/live/safety-relay";
import { SAFETY_BOARD, SAFETY_SOURCE } from "@/lib/live/safety-messages";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const invalid = new URL(request.url).search !== "";
  const feed = invalid ? null : await readSafety();
  return Response.json(feed ?? {
    unavailable: true, partial: true, messages: [], fetchedAt: null,
    source: SAFETY_SOURCE, url: SAFETY_BOARD,
  }, {
    status: invalid ? 400 : feed ? 200 : 503,
    headers: { "Cache-Control": "no-store" },
  });
}
