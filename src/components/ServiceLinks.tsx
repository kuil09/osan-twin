import Image from "next/image";
import {guideTopics,serviceInfo,type Anchor,type Service} from "@/lib/local-services/guide";
import styles from "./services.module.css";

export type ShowService=(kind:Service,from?:Anchor)=>void;

export function ServiceIcon({kind,size=42}:{kind:Service;size?:number}) {
  return <Image width={size} height={size} src={"/clay/service-"+kind+".webp"} alt="" unoptimized/>;
}

export function ServiceMenu({open}:{open:ShowService}) {
  return <nav className={styles.menu} aria-label="생활시설 지도">
    {guideTopics.map(kind=><button type="button" key={kind} data-entry={"service-"+kind}
      onClick={e=>{e.currentTarget.focus({preventScroll:true});open(kind)}}>
      <ServiceIcon kind={kind}/><span><strong>{serviceInfo[kind][0]}</strong>
      <small>{serviceInfo[kind][1]}</small></span>
    </button>)}
  </nav>;
}

export function AroundFacility({point,kinds,open}:{point:Anchor;kinds:Service[];open:ShowService}) {
  return <nav aria-label={point.name+" 주변 시설"} className={styles.around}>
    {kinds.map(kind=><button key={kind} data-entry={"around-"+kind} type="button" onClick={e=>{
      e.currentTarget.focus({preventScroll:true});
      open(kind,{name:point.name,lat:point.lat,lon:point.lon});
    }}>
      <ServiceIcon kind={kind} size={28}/><span>주변 {serviceInfo[kind][0]}</span>
    </button>)}
  </nav>;
}
