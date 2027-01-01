"use client";

import Image from "next/image";
import { clayIcon } from "@/lib/clay-icons";
import { civicPlaces } from "@/lib/map/civic-places";
import { haversineM } from "@/lib/format";
import { distanceText } from "@/lib/place-format";
import directory from "@/lib/school-directory.json";
import styles from "./schools.module.css";

const schools = civicPlaces.flatMap(([kind,label,address,lon,lat]) => kind !== "school" ? [] :
  label.split(" · ").map(name => {
    const data = directory.schools.find(s=>s.name===name);
    return { name, lat, lon, address:address.replace(/^경기도 오산시 /,""),
      type: data?.kind ?? "대학교", sector: data?.track ?? data?.sector };
  }));
const order = new Intl.Collator("ko",{numeric:true});
const levels = ["전체","초등학교","중학교","고등학교","특수학교","대학교"] as const;

export function Schools({ home, type, change, open, academies }: {
  home: {lat:number;lon:number} | null;
  type:string;
  change:(type:string)=>void;
  open:(name:string)=>void;
  academies:()=>void;
}) {
  const rows = schools.filter(row=>type==="전체" || row.type===type).map(row=>({
    ...row, distance:home ? haversineM(home.lat,home.lon,row.lat,row.lon) : null,
  })).sort((a,b)=>(a.distance ?? 0)-(b.distance ?? 0) || order.compare(a.name,b.name));
  return <section aria-label="오산 학교" className={styles.panel}>
    <h2><Image unoptimized width={34} height={34} src={clayIcon("school")} alt=""/>오산 학교</h2>
    <p className={styles.guide}>초·중·고와 특수학교는 급식, 학사일정, 시간표를 볼 수 있어요. 대학은 공식 학사일정으로 연결됩니다.</p>
    <div role="group" aria-label="학교 구분" className={styles.levels}>
      {levels.map(level=><button type="button" key={level} aria-pressed={type===level}
        onClick={()=>change(level)}>{level}</button>)}
    </div>
    <div className={styles.meta}>
      <span role="status">{rows.length}곳 · {home ? "집에서 가까운 순" : "이름순"}</span>
      <button type="button" onClick={academies}>학원·교습소 ›</button>
    </div>
    {rows.map(s=><button type="button" className={styles.school} key={s.name} onClick={()=>open(s.name)}>
      <span>
        <strong>{s.name}</strong>
        <small>{s.sector && s.sector+" · "}{s.address}</small>
      </span>
      <small>{s.distance!==null && distanceText(Math.round(s.distance))}</small>
      <span aria-hidden="true">›</span>
    </button>)}
  </section>;
}
