import { badgeFlags } from "@/lib/osaek-badges";
import { directoryExpiry, fallbackExpiry, withinDirectoryDeadline } from "@/lib/live/public-directory";
import archive from "@/lib/live/osaek-reviewed.json";
import { retryHeaders } from "@/lib/live/provider-request";
import { payDirectory } from "@/lib/live/osaek-feed";
import { type PayFeed, datedReview } from "@/lib/live/osaek-directory";
import { DAY_MS, seoulDay } from "@/lib/service-day";
import { sharingFeed } from "@/lib/share-eligibility";

export const preferredRegion = "icn1";
export const maxDuration = 60;
const noStore = { "Cache-Control":"no-store" };

function response(data:PayFeed,day:string,badges:boolean,archived=false) {
  const midnight = Date.parse(day+"T00:00:00+09:00")+DAY_MS;
  const stale = data.asOf!==day;
  const now=Date.now();
  const validUntil=Math.min(midnight,archived ? fallbackExpiry("pay",day,now) : directoryExpiry(data));
  const seconds = Math.max(0,Math.min(stale ? 300 : 21600,Math.floor((validUntil-now)/1000)));
  const body = badges ? {asOf:data.asOf,stale,validUntil,...badgeFlags(data.items)}
    : {...data,...sharingFeed("pay",archive,data.items,day),stale,archived,validUntil};
  return Response.json(body,{headers:{
    "Cache-Control":"public, max-age=0, must-revalidate",
    "CDN-Cache-Control":"public, s-maxage="+seconds+", must-revalidate",
  }});
}

export async function GET(request:Request) {
  const search = new URL(request.url).search;
  const badges = search==="?view=badges";
  if (search && !badges)
    return Response.json({error:"오산시 전체 가맹점만 제공합니다."},{status:400,headers:noStore});
  const day = seoulDay(new Date()).date;
  const reviewed = datedReview(archive, day);
  const pending = payDirectory(day);
  if (pending === "reviewed") return response(archive,day,badges,true);
  if (pending) {
    const data = await withinDirectoryDeadline(pending,Boolean(reviewed));
    const today = seoulDay(new Date()).date;
    if (data && datedReview(data,today)) return response(data,today,badges);
  }
  const today = seoulDay(new Date()).date;
  if (reviewed && datedReview(reviewed,today)) return response(reviewed,today,badges,true);
  return Response.json({error:"오색전 가맹점 목록을 불러오지 못했어요."},{status:503,headers:retryHeaders("gg","RegionMnyFacltStus")});
}
