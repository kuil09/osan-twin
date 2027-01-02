import { publicationHeaders } from "@/lib/live/publisher-cache";
import { placeVideos } from "@/lib/live/place-videos";

export async function GET(request: Request) {
  // Never fan out a cache-busting URL to a provider.
  if (new URL(request.url).search) return new Response(null, {status:400,headers:{"Cache-Control":"no-store"}});
  const result=await placeVideos();
  return Response.json(result,{headers:publicationHeaders(result.validUntil,result.partial)});
}
