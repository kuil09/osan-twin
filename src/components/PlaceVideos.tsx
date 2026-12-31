"use client";

import Image from "next/image";
import dynamic from "next/dynamic";
import type { PlaceVideo } from "@/lib/map/post-label";
import "./place-videos.css";

const Player = dynamic(()=>import("./YouTubePlayer"),{ssr:false});
const titles={guide:"장소 소개",report:"영상 소식",archive:"기록 영상"};
export type VideoSection=keyof typeof titles;

type OpenPlace=(item:PlaceVideo)=>void;

export function VideoCard({item,open}:{item:PlaceVideo;open?:OpenPlace}) {
  const {video,source,date,title,name,url}=item;
  return <article className="video-card">
    {open && <button type="button" className="video-venue" data-entry={item.id} aria-label={name+" 시설 안내"}
      onClick={()=>open(item)}>{name} ›</button>}
    <div className="video-byline">
      {!open && <b>{titles[video.category]}</b>}
      <span>{source}</span>
      <time dateTime={date}>{date.replaceAll("-",".")} 게시</time>
    </div>
    <p className="video-title">{title}</p>
    <div className="video-actions">
      <a className="youtube-watch" href={url} target="_blank" rel="noopener noreferrer" aria-label={title+" · YouTube에서 보기 (새 창)"}>
        <Image unoptimized width={23} height={16} src="/youtube-16.svg" alt=""/>
        YouTube에서 보기 ↗
      </a>
      {video.checkPlayer && <Player key={video.id} item={item}/>}
    </div>
  </article>;
}

export function VenueVideos({videos,site,name}:{videos?:PlaceVideo[]|null;site?:string;name:string}) {
  const matches=videos?.filter(({video,name:place})=>site
    ? video.site===site || video.alsoAt===site : place===name);
  if(!matches?.length)return null;
  return <section className="venue-videos" aria-label={name+" 영상"}>
    {matches.map(item=><VideoCard key={item.id} item={item}/>)}
  </section>;
}

export function VideoIndex({videos,section,select,open,retry}:{
  videos?:PlaceVideo[]|null;section:VideoSection;select:(section:VideoSection)=>void;open:OpenPlace;retry:()=>void;
}) {
  const entries=videos?.filter(({video})=>video.category===section);
  return <section className="video-index" aria-label="오산 영상">
    <h2>영상으로 보는 오산</h2>
    <div className="video-tabs" role="group" aria-label="영상 종류">
      {(Object.keys(titles) as VideoSection[]).map(key=>
        <button key={key} type="button" aria-pressed={key===section} onClick={()=>select(key)}>{titles[key]}</button>)}
    </div>
    {videos===undefined ? <p role="status">오산 영상을 불러오고 있어요.</p>
      : videos===null ? <p role="status">영상을 불러오지 못했어요. <button className="nearby-retry" type="button" onClick={retry}>다시 시도</button></p>
      : !entries?.length ? <p role="status">{titles[section]} 탭에 표시할 영상이 없어요.</p>
      : entries.map(item=><VideoCard key={item.id} item={item} open={open}/>)}
  </section>;
}
