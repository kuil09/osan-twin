import type { Entry } from "../civic-feed";
import { sites } from "../map/sites";
import { civicPlaces } from "../map/civic-places";
import { facilities } from "../map/municipal";
import type { MapPost } from "../map/post-label";
import { DAY_MS, seoulDay } from "../service-day";

type Location={name:string;lat?:number|null;lon?:number|null};
type Mention=Entry & {mentions?:string[]};

// A visibility deadline, never a claim about the venue's hours. Only use
// dates in the headline, not unrelated dates elsewhere in an RSS excerpt.
function lastVisibleDay(row:Mention) {
  let last=seoulDay(new Date(Date.parse(row.date)+13*DAY_MS)).date;
  const limit=(year:number,month:number,day:number)=>{
    const date=new Date(Date.UTC(year,month-1,day));
    if (date.getUTCFullYear()!==year || date.getUTCMonth()!==month-1 || date.getUTCDate()!==day) return;
    const iso=date.toISOString().slice(0,10);
    if (iso<last) last=iso;
  };
  const {title}=row;
  const y=Number(row.date.slice(0,4)), m=Number(row.date.slice(5,7));
  if (/해맞이|새해\s*첫\s*(?:해돋이|일출)|신정/.test(title)) {
    // Expire the announcement and its correction together, regardless of
    // their publication order. A year-end post may mention both years.
    const years=[...title.matchAll(/(20\d\d)\s*년/g)];
    limit(Number(years.at(-1)?.[1] ?? y+(m===12?1:0)),1,1);
  } else if (/휴관|휴무|휴장|운영\s*중단|통제|행사|개최|축제|취소|마감|종료/.test(title)) {
    const dates=[...title.matchAll(/(?:(20\d\d)\s*년\s*)?(\d{1,2})\s*월\s*(\d{1,2})\s*일/g)];
    const end=dates.at(-1);
    if (end) {
      const month=Number(end[2]);
      const tail=title.slice(end.index!+end[0].length);
      const range=tail.match(/^\s*(?:\([^)]{1,3}\))?\s*(?:[~∼–-]|부터|과|,)\s*(\d{1,2})\s*일/);
      limit(Number(end[1] ?? y+(m===12 && month===1?1:m===1 && month===12?-1:0)),month,Number(range?.[1] ?? end[3]));
    }
  }
  return last;
}

const correction = /취소|연기|중단|정정/;
export function safeDuringOutage(title:string) {
  return correction.test(title) || !/행사|예정|축제|모집|해맞이|해돋이|개최|참여|신청|마켓/.test(title);
}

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
  const today=seoulDay(now).date;
  const result=new Map<string,MapPost>();
  const newest=[...rows].sort((a,b)=>
    b.date.localeCompare(a.date) || (b.time??"").localeCompare(a.time??""));
  for(const row of newest) {
    const stamp=Date.parse(row.date+"T"+(row.time??"00:00")+":00+09:00");
    const url=/^https:\/\/blog\.naver\.com\/(osan_si|yooa0618)\/([0-9]{1,15})$/.exec(row.url);
    if(!url || !row.title.trim() || !Number.isFinite(stamp) || stamp>now.getTime()) continue;
    const through=lastVisibleDay(row);
    if (through<today) continue;
    for(const name of row.mentions ?? []) {
      const p=places.get(name);
      if(!p || p.lat==null || p.lon==null) continue;
      const chosen=result.get(name);
      if (chosen) {
        // An older correction should not suppress unrelated newer news
        // about this venue. A repost of the cancelled sunrise is different.
        const newYear=/해맞이|새해\s*첫\s*(?:해돋이|일출)/;
        if (!correction.test(row.title) || correction.test(chosen.title) ||
            !newYear.test(row.title) || !newYear.test(chosen.title) || chosen.through!==through) continue;
      }
      result.set(name,{id:url[1]+"-"+url[2]+"-"+name,name,lat:p.lat,lon:p.lon,title:row.title,
        date:row.date,time:row.time,through,source:row.source,url:row.url});
    }
  }
  return [...result.values()];
}
