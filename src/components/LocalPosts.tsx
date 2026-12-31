"use client";

import { useEffect, useState } from "react";
import { pollJson } from "@/lib/live/client-cache";
import type { MapPost } from "@/lib/map/post-label";
import { DAY_MS, seoulDay } from "@/lib/service-day";

// One public list per window. Panning, zooming and changing the saved home
// have no effect on this request. Give the scene files network priority.
export function useLocalPosts() {
  const [posts,setPosts]=useState<MapPost[]>([]);
  useEffect(()=>{
    let stop:(()=>void)|undefined;
    const timer=window.setTimeout(()=>{
      stop=pollJson<{posts:MapPost[]}>("/api/local-posts",30*60_000,result=>{
        const cutoff=seoulDay(new Date(Date.now()-13*DAY_MS)).date;
        setPosts(Array.isArray(result?.posts) ? result.posts.filter(p=>p.date>=cutoff) : []);
      },60_000);
    },1600);
    return ()=>{clearTimeout(timer); stop?.()};
  },[]);
  return posts;
}

export function LocalPost({post,posts}:{post:MapPost;posts:MapPost[]}) {
  const item=posts.find(p=>p.id===post.id);
  if(!item) return <p role="status">새 글이 올라왔거나 게시물이 목록에서 내려갔어요. 지도에서 최근 글을 확인해 주세요.</p>;
  return <article className="local-post">
    <small>{item.name} 관련 글</small>
    <h2>{item.title}</h2>
    <p>{item.source} · {item.date} {item.time} 게시</p>
    <a href={item.url} rel="noopener noreferrer" target="_blank">블로그에서 원문 읽기 ↗</a>
  </article>;
}
