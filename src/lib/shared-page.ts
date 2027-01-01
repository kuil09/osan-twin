import {cache} from "react";
import type {Metadata} from "next";
import {notFound} from "next/navigation";
import {publicOrigin,shareCode,shareHref,type SharedPlace} from "./share";
import {serviceInfo,type Service} from "./local-services/guide";

export const appTitle="오산 트윈";
export const appDescription="우리집 주변 교통과 생활시설부터 학교 일정, 동네 소식까지 오산의 입체 지도에서 살펴보세요.";
export type SharedQuery={searchParams:Promise<{place?:string|string[]}>};

export function socialMeta(title:string,description:string,url?:string):Metadata {
  const images=[{url:publicOrigin+"/clay/osan-preview.png",width:1200,height:630,alt:"오산 트윈 · 내 손 안의 오산 생활지도"}];
  return {
    title,description,
    ...(url && {alternates:{canonical:url}}),
    openGraph:{type:"website",siteName:appTitle,locale:"ko_KR",title,description,url,images},
    twitter:{card:"summary_large_image",title,description,images},
  };
}

export const sharedMetadata=(place:SharedPlace)=>socialMeta(place.name+" · "+appTitle,
  [place.description,place.address,"오산 트윈에서 장소 안내를 열어 보세요."].filter(Boolean).join(" · "),shareHref(place));

// Only a known code can supply a social preview or a public selection.
// Metadata and page share one resolution. Ordinary map opens skip all reads.
const resolve=cache(async(code:string):Promise<SharedPlace|undefined>=>{
  const kind=code.split("-")[0];
  if(Object.hasOwn(serviceInfo,kind)) {
    const {loadCatalog}=await import("./local-services/catalog");
    const {rows}=await loadCatalog(kind as Service);
    const matches=rows.flatMap(row=>{
      const entry={id:row.id,name:row.name,address:row.address};
      const records=row.service==="ice" ? [entry,...row.points.map(point=>({
        ...entry,id:point.id,name:row.name+" · "+point.label,
      }))] : [entry];
      return records.filter(item=>shareCode(kind,item.id)===code);
    });
    if(matches.length!==1)return;
    return {kind,...matches[0],description:serviceInfo[kind as Service][0]};
  }
  const {resolveSharedPlace}=await import("./share-directory");
  return resolveSharedPlace(code);
});

export async function selectedPublicPlace({searchParams}:SharedQuery,market=false) {
  const {place}=await searchParams;
  if (place===undefined) return;
  if(typeof place!=="string" || !/^[a-z]{3,12}-[a-z0-9]{14}$/.test(place))notFound();
  const selected=await resolve(place);
  if(!selected || (selected.kind==="market" || selected.kind==="visit")!==market)notFound();
  return selected;
}
