import { directoryRead, withinDirectoryDeadline } from "@/lib/live/public-directory";
import { haversineM } from "@/lib/format";
import { homeDistrict } from "@/lib/home-candidate";
import archive from "@/lib/live/osaek-reviewed.json";
import apartments from "../../../../data/apt_profiles.json";
import addresses from "@/lib/home-addresses.json";
import { providerJson, providerKey, retryHeaders } from "@/lib/live/provider-request";
import { activeMerchant, readRegister } from "@/lib/live/osaek-register";
import { type PayFeed, directoryEntry, makeStoreList, reviewDirectory, datedReview } from "@/lib/live/osaek-directory";
import { DAY_MS, seoulDay } from "@/lib/service-day";
import { sharingFeed } from "@/lib/share-eligibility";

export const preferredRegion = "icn1";
export const maxDuration = 60;
const noStore = { "Cache-Control":"no-store" };

// One fixed input and one shared, sanitized result. Keep the key and the
// provider's unfiltered pages out of both the data cache and error messages.
async function loadDirectory(day:string) {
  const {count,active} = await readRegister(process.env.GG_OPENAPI_KEY ?? "", {
    request:{json:(url,init)=>providerJson("gg","RegionMnyFacltStus",url,init)},
    project:row=>directoryEntry(row,activeMerchant),
    signal:AbortSignal.timeout(42000),
  });
  return reviewDirectory({
    asOf:day,registrations:count,
    items:makeStoreList(active,addresses.rows,homeDistrict,haversineM),
  },apartments.complexes,homeDistrict);
}

function response(data:PayFeed,day:string,archived=false) {
  const midnight = Date.parse(day+"T00:00:00+09:00")+DAY_MS;
  const stale = data.asOf!==day;
  const seconds = Math.max(0,Math.min(stale ? 300 : 21600,Math.floor((midnight-Date.now())/1000)));
  return Response.json({...data,...sharingFeed("pay",archive,data.items,day),stale,archived},{headers:{
    "Cache-Control":"public, max-age=0, must-revalidate",
    "CDN-Cache-Control":"public, s-maxage="+seconds+", must-revalidate",
  }});
}

export async function GET(request:Request) {
  if (new URL(request.url).search)
    return Response.json({error:"오산시 전체 가맹점만 제공합니다."},{status:400,headers:noStore});
  const day = seoulDay(new Date()).date;
  const reviewed = datedReview(archive, day);
  // A verified list from this KST day already satisfies the daily refresh.
  if (reviewed?.asOf === day) return response(reviewed,day,true);
  const key = providerKey(process.env.GG_OPENAPI_KEY);
  if (key) {
    const pending = directoryRead("pay",day,() => loadDirectory(day));
    const data = await withinDirectoryDeadline(pending,Boolean(reviewed));
    const today = seoulDay(new Date()).date;
    if (data && datedReview(data,today)) return response(data,today);
  }
  const today = seoulDay(new Date()).date;
  if (reviewed && datedReview(reviewed,today)) return response(reviewed,today,true);
  return Response.json({error:"오색전 가맹점 목록을 불러오지 못했어요."},{status:503,headers:retryHeaders("gg","RegionMnyFacltStus")});
}
