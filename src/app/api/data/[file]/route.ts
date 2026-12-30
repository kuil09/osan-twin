import { NextResponse } from "next/server";
import { isDataFile, readDataText } from "@/lib/data";

export async function GET(_request: Request, context: { params: Promise<{ file: string }> }) {
  const { file } = await context.params;
  if (!isDataFile(file)) {
    return NextResponse.json({ error: "허용되지 않은 파일입니다." }, { status: 404 });
  }
  const body = await readDataText(file);
  const type = file.endsWith(".geojson") ? "application/geo+json" : "application/json";
  return new NextResponse(body, {
    headers: {
      "Content-Type": `${type}; charset=utf-8`,
      "Cache-Control": "public, max-age=300",
    },
  });
}
