import type { Entry } from "../civic-feed";
import { sites } from "../map/sites";
import { civicPlaces } from "../map/civic-places";
import { facilities } from "../map/municipal";
import type { MapPost } from "../map/post-label";
import { DAY_MS, seoulDay } from "../service-day";

type Location={name:string;lat?:number|null;lon?:number|null};
type Mention=Entry & {mentions?:string[]};

// Locate a verified public venue mentioned by a public channel. A dong, a
// private address and a publisher's current location are not map anchors.
export function mapPosts(rows:Mention[],now:Date,libraries:Location[]=[]) {
  const places=new Map<string,Location>();
  for(const p of [
    ...libraries,...facilities,...civicPlaces.map(([,name,,lon,lat])=>({name,lat,lon})),
    ...sites.filter(s=>!["grocery","mart","vet"].includes(s.model)),
  ]){
    if(Number.isFinite(p.lat) && Number.isFinite(p.lon)) places.set(p.name,p);
  }
  const cutoff=seoulDay(new Date(now.getTime()-13*DAY_MS)).date;
  const result=new Map<string,MapPost>();
  const newest=[...rows].sort((a,b)=>b.date.localeCompare(a.date) || (b.time??"").localeCompare(a.time??""));
  for(const row of newest) {
    const stamp=Date.parse(row.date+"T"+(row.time??"00:00")+":00+09:00");
    const url=/^https:\/\/blog\.naver\.com\/(osan_si|yooa0618)\/([0-9]{1,15})$/.exec(row.url);
    if(!url || !row.title.trim() || !Number.isFinite(stamp) || stamp>now.getTime() || row.date<cutoff) continue;
    for(const name of row.mentions ?? []) {
      const p=places.get(name);
      if(!p || p.lat==null || p.lon==null || result.has(name)) continue;
      result.set(name,{id:url[1]+"-"+url[2]+"-"+name,name,lat:p.lat,lon:p.lon,title:row.title,
        date:row.date,time:row.time,source:row.source,url:row.url});
    }
  }
  return [...result.values()];
}
