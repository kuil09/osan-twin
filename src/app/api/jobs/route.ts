import { directoryRead, withinDirectoryDeadline } from "@/lib/live/public-directory";
import { providerKey } from "@/lib/live/provider-request";
import {currentJobs} from "@/lib/jobs";
import {jobabaFeed} from "@/lib/live/jobaba";
import {verifiedJobs,jobsCheckedAt} from "@/lib/verified-jobs";
import {seoulDay} from "@/lib/service-day";

// Prefer Seoul for Korean public APIs. The Node runtime is also used in the default region.
export const preferredRegion="icn1";
export const maxDuration=30;
export const dynamic="force-dynamic";

export async function GET(request: Request) {
  if (new URL(request.url).search) {
    return Response.json({error:"오산시 전체 일자리만 제공합니다."}, {status:400,headers:{"Cache-Control":"no-store"}});
  }
  const started=Date.now();
  const day=seoulDay(new Date(started)).date;
  const live=providerKey(process.env.GG_OPENAPI_KEY) ? await withinDirectoryDeadline(
    directoryRead("jobs",day,()=>jobabaFeed(started),value=>value.partial), true,
  ) : await jobabaFeed(started);
  const now=Date.now();
  const regional=live && seoulDay(new Date(now)).date===day ? live : await jobabaFeed(now,true);
  const rows=currentJobs(verifiedJobs,regional.items,now);
  const payload={
    ...regional,items:rows.map(row=>row.job),reviewedAt:jobsCheckedAt,
  };
  const midnight=Date.parse(seoulDay(new Date(now)).date+"T00:00:00+09:00")+86400000;
  const boundary=Math.min(midnight,...rows.map(row=>row.upcoming?row.from:row.to));
  const remaining=Math.max(0,Math.min(regional.partial?300:3600,Math.floor((boundary-now)/1000)));
  return Response.json(payload,{headers:{
    "Cache-Control":"public, max-age=0, must-revalidate",
    "CDN-Cache-Control":"public, s-maxage="+remaining+", must-revalidate",
  }});
}
