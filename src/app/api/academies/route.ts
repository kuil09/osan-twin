import { ACADEMY_FEE_DAYS, ACADEMY_REVIEW_DAYS, type Academy } from "@/lib/academies";
import { sharingFeed } from "@/lib/share-eligibility";
import { academyDirectory } from "@/lib/live/academy-feed";
import { locateAcademies, type Building } from "@/lib/live/academy-directory";
import directory from "@/lib/live/academy-directory.json";
import { retryHeaders } from "@/lib/live/provider-request";
import { directoryExpiry, fallbackExpiry, withinDirectoryDeadline } from "@/lib/live/public-directory";
import { DAY_MS, seoulDay } from "@/lib/service-day";

export const preferredRegion = "icn1";
const noStore = { "Cache-Control":"no-store" };
const archive = directory as { asOf: string; items: Academy[]; buildings: Building[] };
export const maxDuration = 30;

function reviewAge(day: string) {
  const age = (Date.parse(day)-Date.parse(archive.asOf))/DAY_MS;
  return age>=0 && age<=ACADEMY_REVIEW_DAYS ? age : null;
}

function respond(items: Academy[], day: string, stale: boolean, validUntil: number) {
  const list = sharingFeed("academy", archive, locateAcademies(items,archive.buildings), seoulDay(new Date()).date);
  const feed = { ...list, asOf: day, stale, validUntil };
  const seconds = Math.min(stale ? 300 : 6*3600, (validUntil-Date.now())/1000);
  return Response.json(feed, { headers: {
    "Cache-Control": "public, max-age=0, s-maxage=" + Math.max(0, Math.floor(seconds)) + ", must-revalidate",
  } });
}

export async function GET(request: Request) {
  if (new URL(request.url).searchParams.size)
    return Response.json({ error:"오산시 전체 목록만 제공합니다." }, { status:400, headers:noStore });
  const day = seoulDay(new Date()).date;
  const pending = academyDirectory(day);
  if (pending) {
    const result = await withinDirectoryDeadline(pending, reviewAge(day) !== null);
    if (result && seoulDay(new Date()).date===day) {
      const expires = Math.min(directoryExpiry(result),Date.parse(day+"T00:00:00+09:00")+DAY_MS,result.at+DAY_MS/2);
      if (expires>Date.now()) return respond(result.items,day,false,expires);
    }
  }
  // A slow lookup can cross midnight, changing fee and pause eligibility.
  const today = seoulDay(new Date()).date;
  const age = reviewAge(today);
  if (age === null)
    return Response.json({ error:"오산시 학원 명부를 갱신하지 못했어요." }, {status:503,headers:retryHeaders("neis","acaInsTiInfo")});
  const items = archive.items.map(row=>{
    const item={...row};
    if (age>0) delete item.paused;
    if (age>ACADEMY_FEE_DAYS) delete item.fees;
    return item;
  });
  const midnight = Date.parse(today+"T00:00:00+09:00")+DAY_MS;
  return respond(items,archive.asOf,true,Math.min(midnight,fallbackExpiry("academies",today,Date.now())));
}
