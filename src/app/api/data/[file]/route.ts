import { dataNotice } from "@/lib/licenses";
import { readMapDataText } from "@/lib/map/map-data";
import { NextResponse } from "next/server";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { getSnapshotEvents } from "@/lib/live/events";
import { cached } from "@/lib/live/cache";
import { isDataFile, readDataText } from "@/lib/data";

const compress = promisify(gzip);

async function eventArchive() {
  const snapshot = await getSnapshotEvents();
  const count = snapshot.events.length;
  return JSON.stringify({
    ...snapshot,
    freshness_window_days: 30,
    summary_counts: {
      total_events: count, official_board_items: count, clustered_news_events: 0,
      by_board: Object.fromEntries(Object.entries(snapshot.board_fetch_status).map(([name,row])=>[name,row.items])),
    },
  });
}

export async function GET(request: Request, context: { params: Promise<{ file: string }> }) {
  const { file } = await context.params;
  if (!isDataFile(file)) {
    return NextResponse.json({ error: "허용되지 않은 파일입니다." }, { status: 404 });
  }
  const params = new URL(request.url).searchParams;
  const archive = params.get("format") === "gzip";
  const map = params.get("view") === "map";
  const read = map ? readMapDataText : readDataText;
  const licensed = async () => {
    // Apply the same editorial and origin checks to the public archive in
    // JSON, gzip and reduced map requests. Never expose the private input.
    const raw = file === "events.json" ? await eventArchive() : await read(file);
    const notice = dataNotice(file);
    // All covered downloads are top-level objects. Preserve coordinates, field
    // precision and ordering without parsing a citywide GeoJSON a second time.
    if (!notice || !/^\s*\{/.test(raw)) return raw;
    return '{"_license":' + JSON.stringify(notice) + "," + raw.slice(raw.indexOf("{") + 1);
  };
  const body = archive
    ? await cached((map ? "map:gzip:" : "gzip:") + file, 300_000, async () => compress(await licensed(), { level: 4 }))
    : await licensed();
  const type = file.endsWith(".geojson") ? "application/geo+json" : "application/json";
  return new NextResponse(body, {
    headers: {
      "Content-Type": archive ? "application/gzip" : `${type}; charset=utf-8`,
      "Cache-Control": "public, max-age=300",
    },
  });
}
