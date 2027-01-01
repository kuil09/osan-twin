"use client";
import Image from "next/image";
import { clayIcon } from "@/lib/clay-icons";
import { useLocalClock } from "./OpeningHours";
import { DAY_MS, seoulDay } from "@/lib/service-day";
import { healthTime } from "@/lib/home-health";
import { HOME_RADIUS_M } from "@/lib/home-range";
import type { NearbyPlace } from "@/lib/nearby";

export type HealthKind = "clinic" | "pharmacy";
export function HealthList({places,selected,onDate,onOpen,previous,kind,onKind}:{
  kind:HealthKind;onKind:(kind:HealthKind)=>void;
  places:NearbyPlace[];selected:string;onDate:(date:string)=>void;
  onOpen:(place:NearbyPlace,date:string)=>void;previous:boolean;
}) {
  const now=useLocalClock();
  const days=[now,new Date(now.getTime()+DAY_MS)];
  const tomorrow=selected===seoulDay(days[1]).date;
  const when=days[tomorrow ? 1 : 0];
  const day=seoulDay(when);
  const groups=(["clinic","pharmacy"] as const).map(type=>{
    const rows=places.filter(item=>item.kind===type)
      .map(place=>({place,...healthTime(place,when,tomorrow)}))
      .sort((a,b)=>Number(b.available)-Number(a.available));
    const count=rows.filter(row=>row.available).length;
    const name=type==="clinic"?"병의원":"약국";
    const description=count>0&&!previous?(tomorrow?"운영 예정 ":type==="clinic"?"진료 중 ":"영업 중 ")+count+"곳":"";
    return {type,rows,count,name,description};
  });
  const active=groups.find(g=>g.type===kind && g.rows.length) ?? groups.find(g=>g.rows.length) ?? groups[0];
  return <div className="health-list">
    <div role="group" aria-label="운영 날짜" className="health-dates">
      {days.map((d,index)=>{
        const item=seoulDay(d);
        return <button key={item.date} type="button" aria-pressed={item.date===day.date} onClick={()=>onDate(item.date)}>
          {index?"내일":"오늘"} {item.month}/{item.dayOfMonth}({item.name}) {item.holiday}
        </button>
      })}
    </div>
    <div className="health-kind" role="group" aria-label="시설 종류">
      {groups.map(({type,name,description,rows})=>
        <button key={type} type="button" aria-pressed={active.type===type} disabled={!rows.length} onClick={()=>onKind(type)}>
          <Image unoptimized src={clayIcon(type)} width={28} height={28} alt=""/>
          <span><b>{name} {rows.length}곳</b>{description && <small>{description}</small>}</span>
        </button>
      )}
    </div>
    <p className="small muted">집에서 직선 {HOME_RADIUS_M}m 이내 · {previous ? "이전 목록" : tomorrow ? "내일 여는 곳 먼저" : "지금 여는 곳 먼저"}</p>
    {(tomorrow || day.holiday || previous) && <p className="small">방문 전 전화로 {day.holiday ? "공휴일 " : ""}운영시간과 접수 마감을 확인하세요.</p>}
    {!active.rows.length && <p>이 범위에 등록된 병의원이나 약국이 없어요.</p>}
    <section aria-label={active.name}>
      {active.rows.map(({place,available,text})=><button key={place.id} type="button" className="health-row" data-entry={place.id}
        onClick={event=>{event.currentTarget.focus({preventScroll:true});onOpen(place,day.date)}}>
        <span><b>{place.name}</b>{place.dist_m!=null && <small>{place.dist_m}m</small>}</span>
        {text && (!previous || tomorrow) && <strong data-open={available}>{text}</strong>}
      </button>)}
    </section>
  </div>;
}
