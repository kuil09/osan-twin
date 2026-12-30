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
  const archive = new URL(request.url).searchParams.get("format") === "gzip";
  const body = archive
    ? await cached("gzip:" + file, 300_000, async () => compress(await readDataText(file), { level: 4 }))
    : await readDataText(file);
  const type = file.endsWith(".geojson") ? "application/geo+json" : "application/json";
  return new NextResponse(body, {
    headers: {
      "Content-Type": archive ? "application/gzip" : `${type}; charset=utf-8`,
      "Cache-Control": "public, max-age=300",
    },
  });
}
