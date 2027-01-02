import { benefitsFeed, feedTtl } from "@/lib/live/benefits";

export const maxDuration = 30;
export const dynamic = "force-dynamic";
export const preferredRegion = "icn1";

export async function GET(request: Request) {
  if (new URL(request.url).search) {
    return Response.json({ error: "생활 혜택은 전체 목록으로 제공해요." }, {
      status: 400, headers: { "Cache-Control": "no-store" },
    });
  }
  const data = await benefitsFeed();
  return Response.json(data, { headers: {
    "Cache-Control": "public, max-age=0, must-revalidate",
    "CDN-Cache-Control": "public, s-maxage=" + feedTtl(data) + ", must-revalidate",
  } });
}
