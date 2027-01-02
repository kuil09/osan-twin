import { directoryExpiry, fallbackExpiry, withinDirectoryDeadline } from "@/lib/live/public-directory";
import {currentJobs} from "@/lib/jobs";
import {jobabaDirectory,jobabaFeed} from "@/lib/live/jobaba";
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
  const pending=jobabaDirectory(started);
  const live=pending ? await withinDirectoryDeadline(pending,true) : await jobabaFeed(started);
  const now=Date.now();
  const today=seoulDay(new Date(now)).date;
  const regional=live && today===day ? live : await jobabaFeed(now,true);
  const rows=currentJobs(verifiedJobs,regional.items,now);
  const midnight=Date.parse(today+"T00:00:00+09:00")+86400000;
  // A CDN miss seconds before the shared scan expires must not add an hour.
  // The same absolute ceiling also bounds the browser and WebMCP cache.
  const sharedUntil=live===regional ? directoryExpiry(regional) : fallbackExpiry("jobs",today,now);
  const validUntil=Math.min(midnight,sharedUntil,...rows.map(row=>row.upcoming?row.from:row.to));
  const payload={...regional,items:rows.map(row=>row.job),reviewedAt:jobsCheckedAt,validUntil};
  const remaining=Math.max(0,Math.min(regional.partial?300:3600,Math.floor((validUntil-now)/1000)));
  return Response.json(payload,{headers:{
    "Cache-Control":"public, max-age=0, must-revalidate",
    "CDN-Cache-Control":"public, s-maxage="+remaining+", must-revalidate",
  }});
}
