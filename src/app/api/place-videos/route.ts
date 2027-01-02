import { placeVideos } from "@/lib/live/place-videos";

export async function GET(request: Request) {
  // Never fan out a cache-busting URL to a provider.
  if (new URL(request.url).search) return new Response(null, {status:400,headers:{"Cache-Control":"no-store"}});
  const result=await placeVideos();
  return Response.json(result,{headers:{"Cache-Control":result.partial
    ? "public, max-age=60, s-maxage=300" : "public, max-age=60, s-maxage=1800"}});
}
