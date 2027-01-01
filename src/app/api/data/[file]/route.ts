import { createHash } from "node:crypto";
import { mapRevisions } from "@/lib/map/initial-files";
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

const noStore = { "Cache-Control": "no-store" };
const immutable = {
  "Cache-Control": "public, max-age=31536000, immutable",
  "CDN-Cache-Control": "public, s-maxage=31536000, immutable",
};
const ordinary = {
  "Cache-Control": "public, max-age=300, must-revalidate",
  "CDN-Cache-Control": "public, s-maxage=300, must-revalidate",
};

export async function GET(request: Request, context: { params: Promise<{ file: string }> }) {
  const { file } = await context.params;
  const url = new URL(request.url);
  if (!isDataFile(file) || url.pathname !== "/api/data/" + file) {
    return NextResponse.json({ error: "허용되지 않은 파일입니다." }, { status: 404, headers: noStore });
  }
  const archive = url.searchParams.get("format") === "gzip";
  const map = url.searchParams.get("view") === "map";
  const version = url.searchParams.get("v");
  const layer = map && Object.hasOwn(mapRevisions, file);
  // Check the wire spelling too. Equivalent encodings, repeated parameters,
  // tracking IDs and address fields must not create extra public cache keys.
  const parts = [map && "view=map", archive && "format=gzip", version && "v=" + version].filter(Boolean);
  if (url.search !== (parts.length ? "?" + parts.join("&") : "") ||
    (version !== null && (!layer || !/^[a-f0-9]{24}$/.test(version)))) {
    return NextResponse.json({ error: "지원하지 않는 자료 요청입니다." }, { status: 400, headers: noStore });
  }
  if (version !== null && version !== mapRevisions[file as keyof typeof mapRevisions]) {
    // A previous deployment may still have an open page. Do not publish
    // today's bytes under yesterday's immutable URL or echo any user input.
    return NextResponse.json({ revisions: mapRevisions }, { status: 409, headers: noStore });
  }
  const read = map ? readMapDataText : readDataText;
  const licensed = async () => {
    // Apply the same editorial and origin checks to the public archive in
    // JSON, gzip and reduced map requests. Never expose the private input.
    const raw = file === "events.json" ? await eventArchive() : await read(file);
    const notice = dataNotice(file, map ? "map" : "archive");
    // All covered downloads are top-level objects. Preserve coordinates, field
    // precision and ordering without parsing a citywide GeoJSON a second time.
    if (!notice || !/^\s*\{/.test(raw)) return raw;
    return '{"_license":' + JSON.stringify(notice) + "," + raw.slice(raw.indexOf("{") + 1);
  };
  const encode = async () => {
    const bytes = await licensed();
    return {
      revision: layer ? createHash("sha256").update(bytes).digest("hex").slice(0, 24) : null,
      body: archive ? await compress(bytes, { level: 4 }) : bytes,
    };
  };
  const { body, revision } = archive
    ? await cached((map ? "map:gzip:" : "gzip:") + file, 300_000, encode)
    : await encode();
  // Guard against a release that changes a source, attribution or filter
  // without updating its digest. Only verified public bytes are immutable.
  if (version !== null && revision !== version) {
    return NextResponse.json({ error: "지도 자료 버전을 확인해 주세요." }, { status: 503, headers: noStore });
  }
  const type = file.endsWith(".geojson") ? "application/geo+json" : "application/json";
  return new NextResponse(body, {
    headers: {
      "Content-Type": archive ? "application/gzip" : `${type}; charset=utf-8`,
      ...(version === null ? ordinary : immutable),
    },
  });
}
