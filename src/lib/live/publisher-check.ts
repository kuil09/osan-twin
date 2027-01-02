import { duringTerm } from "../civic-feed";
import { cached, cachedAt } from "./cache";
import { cityFeed, mayorFeed, mpBlogFeed } from "./civic-posts";
import { channel, latestVideos } from "./mp-videos";
import { publisherTtl } from "./publisher-cache";
import { channelUploads } from "./youtube";

const sources = {
  "city-blog": ["civic:blog:city",cityFeed],
  "mayor-blog": ["civic:blog:mayor",mayorFeed,"오산시장"],
  "mp-blog": ["civic:blog:mp",mpBlogFeed,"국회의원"],
  "city-video": ["place-videos:feed:city",()=>channelUploads("city")],
  "culture-video": ["place-videos:feed:culture",()=>channelUploads("culture")],
  "art-video": ["place-videos:feed:art",()=>channelUploads("art")],
  "mp-video": ["civic:videos:"+channel,()=>cached("civic:videos:"+channel,publisherTtl,latestVideos),"국회의원"],
} as const;

type Publisher = keyof typeof sources;
export type PublisherChecks = Partial<Record<Publisher, {
  status:"ok"|"timeout"|"error"|"inactive"; attemptedAt?:number; successAt?:number; count?:number;
}>>;

// This runs once under the existing Seoul-day lease, not in the report.
// Seven fixed public XML endpoints, no keys, scraping, oEmbed or playback.
// Keep only an aggregate of validated public entries before UI deduplication.
export async function checkPublishers(day:string, previous?:PublisherChecks) {
  const checks:PublisherChecks={};
  await Promise.all((Object.keys(sources) as Publisher[]).map(async id=>{
    const [key,read,role]=sources[id];
    if(role && !duringTerm(role,day)) {
      checks[id]={status:"inactive"};
      return;
    }
    const attemptedAt=Date.now();
    try {
      const rows=await read();
      const successAt=cachedAt(key);
      if(!successAt || successAt>Date.now() || Date.now()-successAt>=publisherTtl)
        throw Error("Expired publisher result");
      checks[id]={status:"ok",attemptedAt,successAt,count:rows.length};
    } catch (error) {
      const timeout=error instanceof Error && (error.name==="TimeoutError" || error.name==="AbortError");
      const last=previous?.[id]?.successAt;
      checks[id]={status:timeout?"timeout":"error",attemptedAt,
        successAt:typeof last==="number" && Number.isSafeInteger(last) && last>0 && last<=attemptedAt?last:undefined};
    }
  }));
  return checks;
}
