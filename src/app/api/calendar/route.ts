import { after } from "next/server";
import { readDataJson, type EventsFile } from "@/lib/data";
import { loadNeighborhood, regionalNews } from "@/lib/local-data";
import { kickLocalRefresh, refreshedCheckedAt, refreshedNotices } from "@/lib/live/local-refresh";

export const dynamic = "force-dynamic";

// A shared calendar link doesn't require a residential point. It uses the
// existing board refresh lease and never calls transport or medical providers.
export async function GET() {
  after(kickLocalRefresh);
  const [{today,events}, news] = await Promise.all([
    loadNeighborhood(undefined,refreshedNotices()),
    readDataJson<EventsFile>("events.json").catch(()=>null),
  ]);
  return Response.json({
    today,
    events:news ? regionalNews(news,"",today).map(({title,category,published_at,source,url})=>
      ({title,category,published_at,source,url})) : [],
    local_events:events.map(item=>({...item,checked_at:refreshedCheckedAt(item.id,item.checked_at)})),
  },{headers:{"Cache-Control":"public, max-age=30, s-maxage=60"}});
}
