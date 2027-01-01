"use client";

import {workplaces} from "@/lib/job-locations";
import districts from "@/lib/map/district-boundaries.json";
import styles from "./jobs.module.css";

const w=366,h=332;
const project=(lon:number,lat:number)=>[(lon-126.992)*3182,(37.203-lat)*3952];
const paths=districts.features.map(f=>f.geometry.coordinates.flatMap(p=>p.map(ring=>
  "M"+ring.map(([x,y])=>project(x,y).map(k=>k.toFixed(1)).join(",")).join("L")+"Z")).join(""));
const streets=Array.from(new Set(workplaces.map(p=>p.street)));

export default function WorkplaceMap({ids,street,choose}:{ids:Set<string>;street:string;choose:(s:string)=>void}) {
  const points=workplaces.filter(p=>p.ids.some(id=>ids.has(id)));
  return <div className={styles.workMap} role="group" aria-label="도로별 근무지">
    <svg viewBox={`0 0 ${w} ${h}`} aria-hidden="true" focusable="false">
      {paths.map((d,i)=><path key={i} d={d} fill={i%2===0?"#c7e3d8":"#d3e7d7"} fillRule="evenodd" stroke="#fff" strokeWidth="1.6"/>)}
      {points.map(({name,lon,lat,street:s,badge:[x,y]})=>{
        const [a,b]=project(lon,lat);
        const ink=s===street?"#a64020":"#075d6f";
        return <g key={name}>
          <line x1={x} y1={y} x2={a} y2={b} stroke={ink} strokeWidth="1.6"/>
          <circle cx={a} cy={b} r="4" fill={ink} stroke="white" strokeWidth="1.8"/>
        </g>;
      })}
    </svg>
    <small>오산시</small>
    {streets.map(s=>{
      const list=points.filter(p=>p.street===s);
      if(!list.length)return null;
      const count=list.flatMap(p=>p.ids).filter(id=>ids.has(id)).length;
      const [x,y]=list[0].badge;
      return <button key={s} type="button" aria-pressed={street===s}
        aria-label={s+" 근무 "+count+"건"} onClick={()=>choose(street===s?"":s)}
        style={{left:x/w*100+"%",top:y/h*100+"%"}}>
        <span>{s} <b>{count}</b></span>
      </button>;
    })}
  </div>;
}
