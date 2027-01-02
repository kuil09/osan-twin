import { overBudget, smallBody } from "@/lib/request-budget";
import { after, NextResponse } from "next/server";
import { prepareLocalNotices, kickLocalRefresh } from "@/lib/live/local-refresh";
import { homeDistrict } from "@/lib/home-candidate";
import { HOME_RADIUS_M, SHOP_RADIUS_M } from "@/lib/home-range";
import { nearbyAround } from "@/lib/nearby";

export const preferredRegion = "icn1";
export const dynamic = "force-dynamic";

function coordinate(params: URLSearchParams, key: "lat" | "lon") {
  const values = params.getAll(key);
  if (values.length !== 1 || !/^[+-]?\d+(?:\.\d+)?$/.test(values[0].trim())) return NaN;
  return Number(values[0]);
}

export async function GET(request: Request) {
  return responseFor(request,new URL(request.url).searchParams);
}

// Keep residential coordinates out of URLs, referrers and ordinary access logs.
export async function POST(request: Request) {
  if (new URL(request.url).search || request.headers.get("content-type")?.split(";")[0] !== "application/x-www-form-urlencoded") return new Response(null,{status:400});
  const body = await smallBody(request,128);
  if (!body) return new Response(null,{status:400});
  return responseFor(request,new URLSearchParams(body));
}

async function responseFor(request: Request, searchParams: URLSearchParams) {
  const lat = coordinate(searchParams, "lat");
  const lon = coordinate(searchParams, "lon");
  // Older clients sent one district hint. Never use it instead of the coordinates.
  const legacy = searchParams.get("dong");
  if (searchParams.size !== (legacy === null ? 2 : 3) ||
      (legacy !== null && !/^[가-힣0-9]{1,10}동$/.test(legacy)) ||
      !Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return NextResponse.json({ error: "위도와 경도를 올바르게 입력해 주세요." }, { status: 400 });
  }
  const dong = homeDistrict(lon, lat);
  if (!dong) return NextResponse.json({ error: "오산시 안의 위치를 선택해 주세요." }, { status: 400 });
  const blocked = overBudget(request,"nearby");
  if (blocked) return blocked;
  after(kickLocalRefresh);
  await prepareLocalNotices();
  const nearby = await nearbyAround(lat, lon, HOME_RADIUS_M, dong, SHOP_RADIUS_M);
  return NextResponse.json(nearby, { headers: { "Cache-Control": "no-store" } });
}
