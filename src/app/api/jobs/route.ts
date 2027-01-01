import {currentJobs} from "@/lib/jobs";
import {jobabaFeed} from "@/lib/live/jobaba";
import {verifiedJobs,jobsCheckedAt} from "@/lib/verified-jobs";
import {seoulDay} from "@/lib/service-day";

// These public lookups use no database. Keep them close to the Korean APIs,
// independent of the default region for transactional routes.
export const runtime="edge";
export const preferredRegion="icn1";
export const dynamic="force-dynamic";

export async function GET() {
  const regional=await jobabaFeed(Date.now());
  const now=Date.now();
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
