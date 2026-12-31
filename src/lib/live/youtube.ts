import { DAY_MS, seoulDay } from "../service-day";
import { cached } from "./cache";
import { field } from "./feed-field";

export const channels = {
  city:{id:"UCkRgpCI9xcjIiZ4q1i9VuVA", name:"오산시", handle:"osan_si"},
  culture:{id:"UCj8y1VyEfAvnhHJ9_q_cWtQ", name:"오산문화재단", handle:"osancf"},
  art:{id:"UCZ6xtb4UTIIdbWm0y3MPU3g", name:"오산시립미술관", handle:"osanmuseumofart"},
} as const;
export type Channel = keyof typeof channels;
export type Upload = { id:string; channel:Channel; title:string; date:string; time?:string };
const ttl = 30 * 60_000;
export const watchUrl = (id:string) => "https://www.youtube.com/watch?v="+id;

function publicTitle(s:unknown):s is string {
  return typeof s==="string" && s.trim().length>0 && s.length<=240 &&
    !/[\u0000-\u001f\u202a-\u202e\u2066-\u2069]|<\/?[a-z][^>]*>|https?:|www\.|0(?:1[016789])[- .]?\d{3,4}[- .]?\d{4}|[\w.+-]+@[\w.-]+\.\w+/i.test(s);
}

// Read only the public title, ID and original publication time. Ignore the
// HTML player, descriptions, thumbnails and any links in the release.
export function parseUploads(xml:string, channel:Channel, now:Date) {
  const account=channels[channel];
  const header=xml.split("<entry>",1)[0];
  const uri="https://www.youtube.com/channel/"+account.id;
  if(!header.includes("<feed ") || field(header,"uri")!==uri || field(header,"name")!==account.name ||
      !xml.trimEnd().endsWith("</feed>") || !xml.includes("<entry>")) throw Error("Unexpected video channel");
  const rows:Upload[]=[];
  const seen=new Set<string>();
  for(const [,entry] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    const id=field(entry,"yt:videoId");
    const title=field(entry,"title");
    const stamp=field(entry,"published");
    if(!/^[\w-]{11}$/.test(id) || seen.has(id) || field(entry,"id")!=="yt:video:"+id ||
        field(entry,"yt:channelId")!==account.id || field(entry,"uri")!==uri ||
        !publicTitle(title) || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d)$/.test(stamp))continue;
    const published=new Date(stamp);
    if(!Number.isFinite(published.getTime()) || published>now ||
      new Date(stamp.slice(0,10)).toISOString().slice(0,10)!==stamp.slice(0,10))continue;
    const {date,minute}=seoulDay(published);
    seen.add(id);
    rows.push({id,channel,title,date,time:[Math.floor(minute/60),minute%60].map(x=>String(x).padStart(2,"0")).join(":")});
  }
  return rows;
}

export function channelUploads(channel:Channel) {
  return cached("place-videos:feed:"+channel,ttl,async()=>{
    const response=await fetch("https://www.youtube.com/feeds/videos.xml?channel_id="+channels[channel].id,
      {cache:"no-store",redirect:"error",signal:AbortSignal.timeout(3200)});
    if(!response.ok)throw Error("Unavailable video channel");
    return parseUploads(await response.text(),channel,new Date());
  });
}

// Use a single bounded cache. A stale-while-revalidate response must
// not extend the life of a withdrawn video for another day.
export function reviewedTitle(id:string, channel:Channel) {
  return cached("place-videos:title:"+channel+":"+id,DAY_MS,async()=>{
    const params=new URLSearchParams({url:watchUrl(id),format:"json"});
    const response=await fetch("https://www.youtube.com/oembed?"+params,
      {cache:"no-store",redirect:"error",signal:AbortSignal.timeout(2600)});
    if([401,404,410].includes(response.status))return null;
    if(!response.ok)throw Error("Unavailable video metadata");
    const {author_url,author_name,title}=await response.json();
    const expected=channels[channel];
    return author_url==="https://www.youtube.com/@"+expected.handle && author_name===expected.name && publicTitle(title)
      ? title as string : null;
  });
}

type Status = {
  id:string;
  snippet?:{channelId?:string;liveBroadcastContent?:string};
  status?:{embeddable?:boolean;privacyStatus?:string;madeForKids?:boolean;uploadStatus?:string};
  contentDetails?:{regionRestriction?:{blocked?:string[];allowed?:string[]}; contentRating?:{ytRating?:string}};
};
export function videoAccess(item:Status|undefined, channel:Channel) {
  if(!item || item.snippet?.channelId!==channels[channel].id || item.status?.privacyStatus!=="public")return "remove";
  const region=item.contentDetails?.regionRestriction;
  return item.status.embeddable===true && item.status.madeForKids===false &&
    item.status.uploadStatus==="processed" && item.snippet.liveBroadcastContent==="none" &&
    !region?.blocked?.includes("KR") && (!region?.allowed || region.allowed.includes("KR")) &&
    item.contentDetails?.contentRating?.ytRating!=="ytAgeRestricted" ? "play" : "link";
}

// A bounded batch for the whole city. No client-provided IDs, location,
// search requests or API credentials in the URL.
export function checkVideos(ids:string[],key:string) {
  const batch=ids.slice().sort().join(",");
  return cached("place-videos:status:"+batch,ttl,async()=>{
    const params=new URLSearchParams({part:"status,snippet,contentDetails",id:batch,
      fields:"items(id,snippet(channelId,liveBroadcastContent),status(embeddable,privacyStatus,madeForKids,uploadStatus),contentDetails(regionRestriction,contentRating/ytRating))"});
    const response=await fetch("https://www.googleapis.com/youtube/v3/videos?"+params,{
      headers:{"X-Goog-Api-Key":key},signal:AbortSignal.timeout(3000),redirect:"error",cache:"no-store",
    });
    if(!response.ok)throw Error("Unavailable player status");
    const {items}=await response.json() as {items:Status[]};
    if(!Array.isArray(items))throw Error("Invalid player status");
    return new Map(items.map(item=>[item.id,item]));
  });
}
