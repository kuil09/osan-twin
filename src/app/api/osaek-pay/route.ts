import { unstable_cache } from "next/cache";
import { haversineM } from "@/lib/format";
import { homeDistrict } from "@/lib/home-candidate";
import addresses from "@/lib/home-addresses.json";
import { cached } from "@/lib/live/cache";
import { activeMerchant, readRegister } from "@/lib/live/osaek-register";
import { checkStoreList, directoryEntry, makeStoreList } from "@/lib/live/osaek-directory";
import { DAY_MS, seoulDay } from "@/lib/service-day";

export const preferredRegion = "icn1";
export const maxDuration = 60;
const noStore = { "Cache-Control":"no-store" };

// One fixed input and one shared, sanitized result. Keep the key and the
// provider's unfiltered pages out of both the data cache and error messages.
const shared = unstable_cache(async (day:string) => {
  const {count,active} = await readRegister(process.env.GG_OPENAPI_KEY ?? "", {
    project:row=>directoryEntry(row,activeMerchant),
    signal:AbortSignal.timeout(42000),
  });
  return checkStoreList({
    asOf:day,registrations:count,
    items:makeStoreList(active,addresses.rows,homeDistrict,haversineM),
  });
}, ["osaek-directory-v1"], {revalidate:86400});

export async function GET(request:Request) {
  if (new URL(request.url).search)
    return Response.json({error:"오산시 전체 가맹점만 제공합니다."},{status:400,headers:noStore});
  const day = seoulDay(new Date()).date;
  if (process.env.GG_OPENAPI_KEY?.trim()) {
    // Collapse cold requests on each instance. Hold a failed result for five
    // minutes as well, so a slow upstream can't turn each tap into a full scan.
    const data = await cached("osaek-directory:"+day,300_000,()=>shared(day).catch((error:unknown)=>{
      // A fixed reason only. Do not log the request, URL, raw exception or row.
      const reason = error instanceof Error ? error.message : "";
      const issue = reason.startsWith("페이지 중복") ? "overlap" :
        reason.includes("열을 확인") ? "schema" : reason.includes("대조가 필요") ? "coverage" :
        reason.includes("바뀌었") ? "changed" : "upstream";
      console.warn("osaek-pay",issue);
      return null;
    }));
    if (data) {
      const midnight = Date.parse(day+"T00:00:00+09:00")+DAY_MS;
      const seconds = Math.max(0,Math.min(21600,Math.floor((midnight-Date.now())/1000)));
      return Response.json(data,{headers:{
        "Cache-Control":"public, max-age=0, must-revalidate",
        "CDN-Cache-Control":"public, s-maxage="+seconds+", must-revalidate",
      }});
    }

  }
  return Response.json({error:"오색전 가맹점 목록을 불러오지 못했어요."},{status:503,headers:noStore});
}
