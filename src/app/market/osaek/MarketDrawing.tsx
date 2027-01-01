import Image from "next/image";
import { memo, useId } from "react";
import layout from "../../../lib/map/osaek-layout.json";
import overview from "./clay/guide.webp";
import closeUp from "./clay/detail.webp";
import { lanes, type Point } from "./guide";
import s from "./market.module.css";

const [width,height] = layout.ground;
const plane = {
  viewBox:`0 0 ${width} ${height}`, width:"100%", height:"100%", preserveAspectRatio:"none",
  "aria-hidden":true, focusable:false,
} as const;

// Two renders from the same orthographic camera. Only the overview needs the
// surrounding neighbourhood. Keep the last frame visible while detail decodes.
function bounds([w,h]:number[]) {
  const x=(width-w)/2, y=(height-h)/2;
  return {
    rect:{x,y,width:w,height:h},
    style:{left:x/width*100+"%",top:y/height*100+"%",width:w/width*100+"%",height:h/height*100+"%"},
  };
}
const wide = bounds(layout.guide);
const centre = bounds(layout.detail);
const road = "M-200 40H600M-200 444H600M48 -120V600M368 -120V600";

// Keep a small street plan usable during download or on image failure.
function StreetPlan() {
  return <svg {...plane} className={s.plan}>
    <rect {...wide.rect} fill="#c4cc9d"/>
    <rect x="48" y="40" width="320" height="404" fill="#f5dfb4"/>
    <path d={road} stroke="#83908e" strokeWidth="17"/>
    <path d={road} stroke="#fffae4" strokeWidth="1.5" strokeDasharray="8 5"/>
    {lanes.map(l=><path key={l.id} d={l.path} stroke={l.color} strokeWidth="13"/>)}
  </svg>;
}

export const MarketDrawing = memo(function MarketDrawing({ active, detail, focus, onLane }: {
  active?:string; detail:boolean; focus?:Point; onLane:(key:string)=>void;
}) {
  const id = useId();
  const lane = lanes.find(l=>l.id===active);
  const arcade = lane?.id==="areum";
  return <>
    <StreetPlan/>
    <Image className={s.clay} style={wide.style} src={overview} unoptimized priority alt="" draggable={false}/>
    {detail && <Image className={s.clay} style={centre.style} src={closeUp} unoptimized loading="eager" alt="" draggable={false}/>}
    <svg {...plane} className={s.routes} fill="none" strokeLinecap="round" strokeLinejoin="round">
      {lane && <>
        <defs>
          <radialGradient id={id+"-light"}>
            <stop offset=".55" stopColor="black"/>
            <stop offset="1" stopColor="black" stopOpacity="0"/>
          </radialGradient>
          <mask id={id} maskUnits="userSpaceOnUse" {...wide.rect}>
            <rect {...wide.rect} fill="white"/>
            <path d={lane.path} stroke="#888" strokeWidth="38"/>
            <path d={lane.path} stroke="black" strokeWidth="26"/>
            {arcade && <rect x="125" y="123" width="104" height="79" rx="9" fill="black"/>}
            {focus && <circle cx={focus.x} cy={focus.y} r="32" fill={`url(#${id}-light)`}/>}
          </mask>
          {arcade && <mask id={id+"-roof"} maskUnits="userSpaceOnUse" {...wide.rect}>
            <rect {...wide.rect} fill="white"/>
            <rect x="164" y="124" width="26" height="51" fill="black"/>
          </mask>}
        </defs>
        <rect {...wide.rect} fill="#1e273e" opacity=".23" mask={`url(#${id})`}/>
        <g mask={arcade ? `url(#${id}-roof)` : undefined} pointerEvents="none">
          <path d={lane.path} stroke={lane.tone} opacity=".78" strokeWidth="12"/>
          <path d={lane.path} stroke={lane.color} strokeWidth="10"/>
          <path d={lane.path} stroke="#fffceb" strokeWidth="1.95" strokeDasharray="2.8 6.4"/>
        </g>
      </>}
      {lanes.map(l=><g className={s.hit} key={l.id} stroke="transparent" onClick={()=>onLane(l.id)}>
        <path d={l.path} strokeWidth="16"/>
        <path d={l.path} strokeWidth="28" vectorEffect="non-scaling-stroke"/>
      </g>)}
    </svg>
  </>;
});
