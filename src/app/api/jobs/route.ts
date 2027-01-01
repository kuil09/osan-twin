import { cached, cachedAt } from "@/lib/live/cache";
import { cityCandidates, cityApplication } from "@/lib/live/city-jobs";
import { seoulDay } from "@/lib/service-day";
import { cityHiring, currentJobs, type CityJobs, type Job } from "@/lib/jobs";
import { verifiedJobs, jobsCheckedAt } from "@/lib/verified-jobs";

export const dynamic="force-dynamic";
const hour=3600000;
const known=new Set(verifiedJobs.map(j=>j.id));

async function getPage(url:string) {
  const response=await fetch(url,{
    cache:"no-store",redirect:"error",signal:AbortSignal.timeout(4000),
    headers:{"Accept-Language":"ko-KR","User-Agent":"osan-twin/0.1 (independent civic viewer)"},
  });
  if (!response.ok || !response.headers.get("content-type")?.includes("text/html")) throw Error("City board unavailable");
  return response.text();
}

async function readCityJobs():Promise<CityJobs> {
  const day=seoulDay(new Date()).date;
  const list=cityCandidates(await getPage(cityHiring),day).filter(item=>!known.has(item.id)).slice(0,5);
  const detail=await Promise.allSettled(list.map(async item=>cityApplication(item,await getPage(item.url))));
  const items:Job[]=detail.flatMap(row=>row.status==="fulfilled" && row.value ? [row.value] : []);
  return {items,partial:detail.some(row=>row.status==="rejected"),checkedAt:new Date().toISOString()};
}

// The handset sends neither a home coordinate nor search criteria. A short
// failure cache allows retry while the reviewed announcements stay usable.
export async function GET() {
  const key="city-job-notices-v1";
  const data=await cached(key,hour,readCityJobs).catch(()=>null);
  const now=Date.now();
  const rows=currentJobs(verifiedJobs,data?.items??[],now);
  const payload={
    items:rows.map(row=>row.job), checkedAt:data?.checkedAt??null, reviewedAt:jobsCheckedAt,
    partial:!data || data.partial,
  };
  const nextBoundary=Math.min(...rows.map(row=>row.upcoming?row.from:row.to));
  const expires=Math.min(nextBoundary, data ? (cachedAt(key)??now)+hour : now+60_000);
  const remaining=Math.max(0,Math.floor((expires-now)/1000));
  return Response.json(payload,{headers:{
    "Cache-Control":"public, max-age=0, must-revalidate",
    "CDN-Cache-Control":"public, s-maxage="+remaining+", must-revalidate",
  }});
}
