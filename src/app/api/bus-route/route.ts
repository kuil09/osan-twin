import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!/^GGB\d{6,12}$/.test(id)) {
    return NextResponse.json({ error: "노선을 찾을 수 없습니다." }, { status: 404 });
  }
  try {
    const body = await readFile(path.join(process.cwd(), "data", "bus_shapes", `${id}.json`), "utf8");
    return new NextResponse(body, {
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "public, max-age=3600",
      },
    });
  } catch {
    return NextResponse.json({ error: "노선을 찾을 수 없습니다." }, { status: 404 });
  }
}
