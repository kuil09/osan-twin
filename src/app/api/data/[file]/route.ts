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
  const acceptsGzip = request.headers.get("accept-encoding")?.split(",").some(value => {
    const [encoding, quality] = value.trim().toLowerCase().split(/\s*;\s*q=/);
    return encoding === "gzip" && (quality === undefined || Number(quality) > 0);
  });
  const body = acceptsGzip
    ? await cached("gzip:" + file, 300_000, async () => compress(await readDataText(file), { level: 4 }))
    : await readDataText(file);
  const type = file.endsWith(".geojson") ? "application/geo+json" : "application/json";
  return new NextResponse(body, {
    headers: {
      Vary: "Accept-Encoding",
      ...(acceptsGzip ? { "Content-Encoding": "gzip" } : {}),
      "Content-Type": `${type}; charset=utf-8`,
      "Cache-Control": "public, max-age=300",
    },
  });
}
