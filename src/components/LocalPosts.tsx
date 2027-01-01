"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { invalidateJson, pollJson } from "@/lib/live/client-cache";
import { VideoCard } from "./PlaceVideos";
import type { MapPost, PlaceVideo } from "@/lib/map/post-label";
import { DAY_MS, seoulDay } from "@/lib/service-day";

// One public list per source and window. Panning, zooming and changing the saved home
// have no effect on this request. Give the scene files network priority.
export function useLocalPosts() {
  const [articles,setArticles]=useState<MapPost[]>([]);
  const [videos,setVideos]=useState<PlaceVideo[]|null>();
  const [attempt,retry]=useState(0);
  const posts=useMemo(()=>videos?.length
    ? [...articles,...videos.filter(p=>p.video.category!=="archive")] : articles,[videos,articles]);
  useEffect(()=>{
    let stop:(()=>void)|undefined;
    let stopVideos:(()=>void)|undefined;
    let midnight=0;
    function expire() {
      clearTimeout(midnight);
      const now=Date.now();
      const today=seoulDay(new Date(now)).date;
      const cutoff=seoulDay(new Date(now-13*DAY_MS)).date;
      setArticles(current=>{
        const active=current.filter(p=>p.date>=cutoff && p.date<=today && (!p.through || p.through>=today));
        return active.length===current.length ? current : active;
      });
      setVideos(current=>{
        if(!current)return current;
        const active=current.filter(p=>p.date<=today && (!p.through || p.through>=today));
        return active.length===current.length ? current : active;
      });
      midnight=window.setTimeout(expire,Date.parse(today+"T00:00:00+09:00")+DAY_MS-now+20);
    }
    document.addEventListener("visibilitychange",expire);
    const timer=window.setTimeout(()=>{
      stop=pollJson<{posts:MapPost[];partial?:boolean}>("/api/local-posts",30*60_000,result=>{
        setArticles(Array.isArray(result?.posts) ? result.posts : []);
        expire();
      },60_000,result=>result.partial===true);
      stopVideos=pollJson<{videos:PlaceVideo[];partial?:boolean}>("/api/place-videos",30*60_000,result=>{
        setVideos(Array.isArray(result?.videos) ? result.videos : null);
        expire();
      },5*60_000,result=>result.partial===true);
    },attempt || location.hash==="#videos" || location.hash.startsWith("#site-") ? 0 : 1600);
    return ()=>{
      clearTimeout(timer);
      clearTimeout(midnight);
      document.removeEventListener("visibilitychange",expire);
      stop?.();
      stopVideos?.();
    };
  },[attempt]);
  return {posts,videos,retryVideos:()=>{invalidateJson("/api/place-videos");setVideos(undefined);retry(n=>n+1)}};
}

export function LocalPost({post,posts,videos,retry,open,onVideos}:{
  post:MapPost;posts:MapPost[];videos?:PlaceVideo[]|null;retry:()=>void;
  open?:(item:PlaceVideo)=>void;onVideos?:()=>void;
}) {
  const item=posts.find(p=>p.id===post.id);
  if(post.video) {
    if(videos===null)return <p role="status">영상 목록을 불러오지 못했어요. <button className="nearby-retry" type="button" onClick={retry}>다시 시도</button></p>;
    if(videos===undefined)return <p role="status">영상을 불러오고 있어요.</p>;
    const selected=videos.find(v=>v.id===post.id);
    if(!selected)return <p role="status">이 영상은 현재 목록에 없어요.</p>;
    return <article className="local-video">
      <h2>{selected.name}</h2>
      <VideoCard item={selected}/>
      {open && <button type="button" className="more-videos" onClick={()=>open(selected)}>시설 안내 ›</button>}
      {onVideos ? <button className="more-videos" type="button" onClick={onVideos}>오산의 다른 영상 보기 ›</button> :
        <Link href="/#videos" prefetch={false} className="more-videos">오산의 다른 영상 보기 ›</Link>}
    </article>;
  }
  if(!item) return <p role="status">새 글이 올라왔거나 게시물이 목록에서 내려갔어요. 지도에서 최근 글을 확인해 주세요.</p>;
  return <article className="local-post">
    <small>{item.name} 관련 글</small>
    <h2>{item.title}</h2>
    <p>{item.source} · {item.date} {item.time} 게시</p>
    <a href={item.url} rel="noopener noreferrer" target="_blank">블로그에서 원문 읽기 ↗</a>
  </article>;
}
