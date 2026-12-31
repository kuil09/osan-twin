import { readMapDataText } from "@/lib/map/map-data";
import { NextResponse } from "next/server";
import { promisify } from "node:util";
import { gzip } from "node:zlib";
import { cached } from "@/lib/live/cache";
import { isDataFile, readDataText } from "@/lib/data";

const compress = promisify(gzip);

export async function GET(request: Request, context: { params: Promise<{ file: string }> }) {
  const { file } = await context.params;
  if (!isDataFile(file)) {
    return NextResponse.json({ error: "허용되지 않은 파일입니다." }, { status: 404 });
  }
  const params = new URL(request.url).searchParams;
  const archive = params.get("format") === "gzip";
  const map = params.get("view") === "map";
  const read = map ? readMapDataText : readDataText;
  const body = archive
    ? await cached((map ? "map:gzip:" : "gzip:") + file, 300_000, async () => compress(await read(file), { level: 4 }))
    : await read(file);
  const type = file.endsWith(".geojson") ? "application/geo+json" : "application/json";
  return new NextResponse(body, {
    headers: {
      "Content-Type": archive ? "application/gzip" : `${type}; charset=utf-8`,
      "Cache-Control": "public, max-age=300",
    },
  });
}
