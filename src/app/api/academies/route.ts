import type { Academy, AcademyFeed } from "@/lib/academies";
import { academyRecord } from "@/lib/academy-records";
import { locateAcademies, readAcademies, type Building } from "@/lib/live/academy-directory";
import directory from "@/lib/live/academy-directory.json";
import { providerJson, providerKey, retryHeaders } from "@/lib/live/provider-request";
import { cached, cachedAt } from "@/lib/live/cache";
import { DAY_MS, seoulDay } from "@/lib/service-day";

export const preferredRegion = "icn1";
const noStore = { "Cache-Control":"no-store" };
const archive = directory as { asOf: string; items: Academy[]; buildings: Building[] };
const halfDay = DAY_MS / 2;

function respond(items: Academy[], day: string, stale: boolean, seconds: number) {
  const feed: AcademyFeed = { items: locateAcademies(items,archive.buildings), asOf: day, stale };
  return Response.json(feed, { headers: {
    "Cache-Control": "public, max-age=0, s-maxage=" + Math.max(0, Math.floor(seconds)) + ", must-revalidate",
  } });
}

export async function GET(request: Request) {
  if (new URL(request.url).searchParams.size)
    return Response.json({ error:"오산시 전체 목록만 제공합니다." }, { status:400, headers:noStore });
  const day = seoulDay(new Date()).date;
  const key = providerKey(process.env.NEIS_API_KEY);
  if (key) {
    const id = "academies-v1:"+day;
    try {
      const items = await cached(id,halfDay,async () => {
        const live = await readAcademies(key,day,academyRecord,false,{
          json:(url,init)=>providerJson("neis","acaInsTiInfo",url,init),
        });
        // Wholesale changes need the independent full-province comparison.
        if (live.items.length < archive.items.length * .8) throw Error("학원 명부 대조 필요");
        return live.items;
      });
      const midnight = Date.parse(day+"T00:00:00+09:00")+DAY_MS;
      const expire = Math.min(midnight,(cachedAt(id) ?? Date.now())+halfDay);
      return respond(items,day,false,Math.min(6*3600,(expire-Date.now())/1000));
    } catch {
      // A verified dated snapshot is useful even during a provider outage.
    }
  }
  const age = (Date.parse(day)-Date.parse(archive.asOf))/DAY_MS;
  if (!Number.isFinite(age) || age < 0 || age > 90)
    return Response.json({ error:"오산시 학원 명부를 갱신하지 못했어요." }, {status:503,headers:retryHeaders("neis","acaInsTiInfo")});
  const items = archive.items.map(row=>{
    const item={...row};
    if (age>0) delete item.paused;
    if (age>14) delete item.fees;
    return item;
  });
  return respond(items,archive.asOf,true,300);
}
