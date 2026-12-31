"use client";

import { createBaseRequest } from "@/lib/map/initial-files";
import { cityMarkers, type CityLife } from "@/lib/map/city-markers";
import { useEffect, useState } from "react";
import { LocalPost, useLocalPosts } from "./LocalPosts";
import type { MapPost } from "@/lib/map/post-label";
import { useHomePins } from "@/lib/home-pins";
import { useMapWeather } from "@/lib/live/use-map-weather";
import { useArrivals } from "@/lib/live/use-arrivals";
import { stopKey } from "@/lib/stop-directory";
import { StopDetails, useStopDirectory } from "./BusStops";
import { usePanelStack } from "./usePanelStack";
import dynamic from "next/dynamic";
import type { HomeMarker } from "@/components/CityMap";

const CityMap = dynamic(() => import("@/components/CityMap").then((mod) => mod.CityMap), {
  ssr: false,
  loading: () => <p className="page">3D 지도를 불러오는 중입니다.</p>,
});

export function CityMapLoader() {
  const [baseRequest] = useState(createBaseRequest);
  useEffect(()=>{
    baseRequest.prepare();
    return baseRequest.cancel;
  },[baseRequest]);
  const [id,setId]=useState("");
  const pins=useHomePins();
  const {mapWeather}=useMapWeather();
  const {all,markers:platforms}=useStopDirectory();
  const {posts,videos,retryVideos}=useLocalPosts();
  const [post,selectPost]=useState<MapPost>();
  const {sheet,setSheet}=usePanelStack<"bus"|"post",{id:string;post?:MapPost}>({id,post},value=>{
    setId(value.id);
    selectPost(value.post);
  });
  const stop=sheet==="bus" ? all.find(s=>s.station_id===id) : undefined;
  const data=useArrivals(stop?.boarding ? undefined : stop?.station_id, true);
  const [markers, setMarkers] = useState<HomeMarker[]>([]);

  useEffect(() => {
    let stop = false;
    void fetch("/api/life").then(async (response) => {
      if (!response.ok || stop) return;
      const payload = await response.json() as CityLife;
      if (!stop) setMarkers(cityMarkers(payload));
    });
    return () => {
      stop = true;
    };
  }, []);

  return <>
    <CityMap {...mapWeather} markers={[...markers,...platforms]} baseRequest={baseRequest} preview={stop}
      localPosts={sheet ? undefined : posts} placeVideos={videos} onPost={p=>{selectPost(p);setSheet("post")}}
      activeId={stop ? stopKey(stop) : undefined}
      onMarker={item=>{
        if(item.kind!=="stop" || !item.id.startsWith("stop:")) return;
        setId(item.id.slice(5));setSheet("bus");
      }}/>
    {sheet && <div className="home-page city-stop-container">
      <section className="home-sheet detail-sheet bus-sheet" aria-label={stop?"버스 정류장":post?.video?"동네 영상":"동네 글"}>
        <div className="panel-actions">
          <button type="button" className="sheet-close" onClick={()=>setSheet(null)}>닫기</button>
        </div>
        {stop ? <StopDetails stop={stop} data={data} all={all} home={false} pins={pins} select={s=>setId(s.station_id)}/> : post && <LocalPost post={post} posts={posts} videos={videos} retry={retryVideos}/>}
      </section>
    </div>}
  </>;
}
