import { readDataJson } from "@/lib/data";
import { cached } from "@/lib/live/cache";
import { cityFeed, mayorFeed } from "@/lib/live/civic-posts";
import { mapPosts, safeDuringOutage } from "@/lib/live/map-posts";

export const dynamic="force-dynamic";

type Events={verified_services?:{libraries?:{name:string;lat?:number|null;lon?:number|null}[]}};

export async function GET() {
  const [city,mayor,libraries]=await Promise.all([
    cityFeed().catch(()=>null),
    mayorFeed().catch(()=>null),
    cached("civic:map:libraries",86_400_000,async()=>
      (await readDataJson<Events>("events.json")).verified_services?.libraries ?? []).catch(()=>[]),
  ]);
  // A partial source outage can hide the cancellation of a scheduled event.
  // Suppress promotional event headlines until both lists are current.
  const rows=[...(city ?? []),...(mayor ?? [])];
  const complete=city!==null && mayor!==null;
  const posts=mapPosts(complete ? rows : rows.filter(row=>safeDuringOutage(row.title)),new Date(),libraries);
  return Response.json({posts,partial:!complete},{
    headers:{"Cache-Control":complete ? "public, max-age=60, s-maxage=1800" : "public, max-age=15, s-maxage=60"},
  });
}
