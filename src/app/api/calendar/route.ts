import { after } from "next/server";
import { readDataJson, type EventsFile } from "@/lib/data";
import { loadNeighborhood, regionalNews } from "@/lib/local-data";
import { prepareLocalNotices, kickLocalRefresh, refreshedNotices } from "@/lib/live/local-refresh";

export const preferredRegion = "icn1";
export const dynamic = "force-dynamic";

// A shared calendar link doesn't require a residential point. It uses the
// shared NEIS schedule cache and never calls transport or medical providers.
export async function GET(request: Request) {
  if (new URL(request.url).search) return Response.json({error:"전체 달력만 제공합니다."},
    {status:400,headers:{"Cache-Control":"no-store"}});
  after(kickLocalRefresh);
  const [{today,events}, news] = await Promise.all([
    prepareLocalNotices().then(()=>loadNeighborhood(undefined,refreshedNotices())),
    readDataJson<EventsFile>("events.json").catch(()=>null),
  ]);
  return Response.json({
    today,
    events:news ? regionalNews(news,"",today).map(({title,category,published_at,source,url})=>
      ({title,category,published_at,source,url})) : [],
    local_events:events,
  },{headers:{"Cache-Control":"public, max-age=30, s-maxage=60"}});
}
