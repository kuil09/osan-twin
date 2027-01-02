import { publicationHeaders, publisherExpiry } from "@/lib/live/publisher-cache";
import { mapLibraries } from "@/lib/live/map-libraries";
import { cityFeed, mayorFeed } from "@/lib/live/civic-posts";
import { mapPosts, safeDuringOutage } from "@/lib/live/map-posts";

export const dynamic="force-dynamic";

export async function GET(request: Request) {
  // Never fan out a cache-busting URL to a provider.
  if (new URL(request.url).search) return new Response(null, {status:400,headers:{"Cache-Control":"no-store"}});
  const [city,mayor,libraries]=await Promise.all([
    cityFeed().catch(()=>null),
    mayorFeed().catch(()=>null),
    mapLibraries().catch(()=>[]),
  ]);
  // A partial source outage can hide the cancellation of a scheduled event.
  // Suppress promotional event headlines until both lists are current.
  const rows=[...(city ?? []),...(mayor ?? [])];
  const complete=city!==null && mayor!==null;
  const posts=mapPosts(complete ? rows : rows.filter(row=>safeDuringOutage(row.title)),new Date(),libraries);
  const validUntil=publisherExpiry([...(city?["civic:blog:city"]:[]),...(mayor?["civic:blog:mayor"]:[])],
    complete?undefined:60_000);
  return Response.json({posts,partial:!complete,validUntil},{headers:publicationHeaders(validUntil,!complete)});
}
