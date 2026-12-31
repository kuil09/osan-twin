import { placeVideos } from "@/lib/live/place-videos";

export async function GET() {
  const result=await placeVideos();
  return Response.json(result,{headers:{"Cache-Control":result.partial
    ? "public, max-age=60, s-maxage=300" : "public, max-age=60, s-maxage=1800"}});
}
