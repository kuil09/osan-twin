"use client";

import { safeHttpUrl, formatClock } from "@/lib/format";
import { seoulDay } from "@/lib/service-day";
import { facilities, recentBulletins } from "@/lib/map/municipal";
import { bulletinId } from "@/lib/map/venue-news";
import { CityNotices } from "./CityNotices";

import type { LifeItem, NearbyPayload } from "./HomeApp";

const dotted=(date:string)=>date.replaceAll("-",".");

function publishedAt(iso:string|null,today:string) {
  if (!iso) return "";
  const stamp=new Date(iso);
  if (!Number.isFinite(+stamp)) return "";
  const day=seoulDay(stamp).date;
  if (day>today) return "";
  const date=day===today ? "오늘" : dotted(day.slice(0,4)===today.slice(0,4)?day.slice(5):day);
  // The ingest job can supply an artificial 04:30 time for date-only bulletins.
  const time=iso.length>10 && !iso.includes("T04:30") ? formatClock(iso) : "";
  return date+(time && time!=="00:00" ? " "+time : "")+" 게시";
}

type Props = {today:string; items:LifeItem[]; regional?:NearbyPayload["events"]};

export function BulletinBoard({today,items,regional}:Props) {
  const seen=new Set<string>();
  const unique=(title:string,url?:string|null)=>{
    // A generic notice-board URL can point at several unrelated titles.
    const key=bulletinId(url) ?? (url||"")+"|"+title.replace(/\s/g,"");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  };
  for(const item of items) unique(item.title,item.url);
  const local=facilities.flatMap(f=>f.name==="오산시청" ? [] :
    recentBulletins(f,today).map(n=>({...n,name:f.name})))
    .sort((a,b)=>b.date.localeCompare(a.date))
    .filter(n=>unique(n.title,n.url));
  // Only suppress official links when we actually rendered the same story.
  const news:NearbyPayload["events"]=[];
  for (const row of regional ?? []) {
    if (unique(row.title,row.url)) news.push(row);
    if (news.length===4) break;
  }
  return <>
    {!!local.length && <details className="city-list facility-bulletins">
      <summary>도서관·보건소 등 시설 공지 · {local.length}건</summary>
      {local.map(n=><a className="today-row" key={n.url+n.title} href={n.url} target="_blank" rel="noreferrer">
        <small>{n.name} · {dotted(n.date)} 게시</small>
        <strong>{n.title} ↗</strong>
      </a>)}
    </details>}
    <CityNotices today={today} exclude={seen}/>
    <a href="#civic" className="today-row">
      <strong>오산시장·국회의원·시의회 활동 ›</strong>
      <small>회의록·보도·영상과 공식 채널</small>
    </a>
    {!!news.length && <h3>지역 소식</h3>}
    {news.map(event=>{
      const url=safeHttpUrl(event.url);
      const text=[publishedAt(event.published_at,today),event.source].filter(Boolean).join(" · ");
      const content=<><small>{text}</small><strong>{event.title}{url && " ↗"}</strong></>;
      return url ? <a key={url+event.title} className="today-row" href={url} target="_blank" rel="noreferrer">{content}</a>
        : <p key={event.title} className="today-row">{content}</p>;
    })}
  </>;
}
