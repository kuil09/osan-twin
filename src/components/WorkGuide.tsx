"use client";

import Image from "next/image";
import { clayIcon } from "@/lib/clay-icons";
import { activeWorks, workAt, pastWork } from "@/lib/map/works";
import { seoulDay } from "@/lib/service-day";
import { useLocalClock } from "@/lib/use-local-clock";
import styles from "./work-guide.module.css";

type Current = NonNullable<ReturnType<typeof workAt>>;

function Tag({entry}:{entry:Current}) {
  return <span className={styles.tag} data-planned={entry.planned}>{entry.label}</span>;
}

export function WorkDetail({name,standalone=false}:{name:string;standalone?:boolean}) {
  const day=seoulDay(useLocalClock()).date;
  const entry=workAt(name,day);
  if (!entry) {
    const past=standalone && pastWork(name,day);
    return past ? <section className={styles.detail} aria-label="지난 사업 안내">
      <strong>지난 사업 안내</strong>
      <p role="status">공사 안내 기간이 끝났어요. 아래 자료는 {past.asOf.replaceAll("-",".")} 기준이에요.</p>
      <a target="_blank" rel="noopener noreferrer" href={past.extraSource ?? past.url}>사업 자료 ↗</a>
    </section> : null;
  }
  const {work}=entry;
  return <section className={styles.detail} aria-label="공사 안내">
    <div className={styles.heading}>
      <Tag entry={entry}/>
      <strong>{work.kind==="시설" ? "이용 안내" : work.kind==="도로" ? "도로 공사" : "건축 공사"}</strong>
    </div>
    <p className={styles.period}>{work.when}</p>
    <p>{work.impact}</p>
    {work.kind==="도로" && <p className={styles.note}>지도에는 공사 구간의 대표 위치를 표시해요. 실제 차로 통제는 현장 안내를 따라 주세요.</p>}
    <div className={styles.meta}>
      <span>{work.asOf.replaceAll("-",".")} 기준</span>
      <a href={work.url} target="_blank" rel="noopener noreferrer">{work.kind==="시설" ? "시설 공지" : "사업 안내"} ↗</a>
    </div>
  </section>;
}

export function WorkList({openFacility}:{openFacility?:(name:string)=>void}) {
  const current=activeWorks(seoulDay(useLocalClock()).date);
  const sections=openFacility ? ["도로","건축","시설"] as const : ["도로"] as const;
  return <>
    {sections.map(kind=>{
      const rows=current.filter(entry=>entry.work.kind===kind);
      if (!rows.length) return null;
      const title=kind==="도로" ? "도로 공사" : kind==="건축" ? "건축 현장" : "시설 공사와 이용 제한";
      return <section key={kind} className={styles.group} aria-label={title}>
        <h3><Image alt="" unoptimized width={26} height={26}
          src={clayIcon(kind==="도로" ? "construction" : kind==="건축" ? "development" : "community_center")}/>
          {title} <span>{rows.length}</span></h3>
        {kind==="도로" && <p className={styles.note}>우회로와 보행 안내는 공사별로 확인하세요. 실제 통제는 현장 상황에 따라 달라져요.</p>}
        {rows.map(entry=>{
          const {name,point,when}=entry.work;
          const content=<><span><strong>{name}</strong>
            <small>{point?.address ?? when}</small>
          </span><Tag entry={entry}/><span aria-hidden="true">›</span></>;
          return point ?
            <a key={name} className={styles.row} href={"#site-"+point.id}>{content}</a> :
            <button key={name} className={styles.row} type="button" onClick={()=>openFacility?.(name)}>{content}</button>;
        })}
      </section>;
    })}
  </>;
}
