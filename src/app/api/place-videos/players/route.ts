import { providerKey } from "@/lib/live/provider-request";
import { eligiblePlayers } from "@/lib/live/place-videos";

export async function GET(request: Request) {
  // Never fan out a cache-busting URL to a provider.
  if (new URL(request.url).search) return new Response(null, {status:400,headers:{"Cache-Control":"no-store"}});
  const key=providerKey(process.env.YOUTUBE_DATA_API_KEY);
  try {
    const ids=key ? await eligiblePlayers(key) : [];
    return Response.json({ids},{headers:{"Cache-Control":"public, max-age=60, s-maxage=300"}});
  } catch {
    return Response.json({ids:[]},{status:503,headers:{"Cache-Control":"no-store"}});
  }
}
