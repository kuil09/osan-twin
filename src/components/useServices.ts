import {useEffect,useMemo,useState} from "react";
import type {GuideView} from "@/lib/local-services/guide";
import {findService,loadCatalog,serviceGroups,serviceOverview,type Catalog} from "@/lib/local-services/catalog";

export function useServices(view:GuideView | undefined, home:{lat:number;lon:number}|null) {
  const [attempt,retry]=useState(0);
  const [saved,setSaved]=useState<Catalog>();
  const [error,setError]=useState<{kind:string;attempt:number}>();
  const kind=view?.kind;
  const data=kind===saved?.kind ? saved : undefined;
  useEffect(()=>{
    if(!kind || data)return;
    let active=true;
    loadCatalog(kind).then(result=>{if(active){setError(undefined);setSaved(result)}},()=>{
      if(active)setError({kind,attempt});
    });
    return ()=>{active=false};
  },[kind,data,attempt]);
  const origin=view?.from;
  const anchor=useMemo(()=>origin ?? (home && {lat:home.lat,lon:home.lon,name:"우리집"}) ?? undefined,[home,origin]);
  const filter=view?.filter, query=view?.query;
  const groups=useMemo(()=>data ? serviceGroups(data.rows,{kind:data.kind,filter,query},anchor) : [],[data,filter,query,anchor]);
  const markers=useMemo(()=>groups.flatMap(g=>g.markers),[groups]);
  const selected=findService(groups,view?.point);
  const point=selected?.markers.find(m=>m.id===view?.point) ?? selected?.markers[0];
  const preview=point ? {...point,serviceRadius:point.service==="yellow" ? 210 : 425} : selected ? undefined :
    view?.map ? serviceOverview(markers,anchor) : markers[0] ?? anchor;
  return {
    anchor,data,groups,markers,selected,point,preview,
    error:!data && !!error && error.kind===kind && error.attempt===attempt,
    retry:()=>retry(n=>n+1),
  };
}
export type ServiceResult=ReturnType<typeof useServices>;
