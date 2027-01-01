import { memo } from "react";
import { lanes } from "./guide";

// Draw an original north-up diagram. The little roof strips describe blocks,
// not individual tenants. Shop positions come from the separate address layer.
const roofs = [
  [59,52,98,100], [129,54,162,99], [191,53,224,100],
  [60,132,99,193], [129,132,162,195], [192,132,225,195], [256,132,345,195],
  [60,226,99,285], [202,225,224,285], [256,225,344,285],
  [60,317,99,348], [130,317,225,348], [60,359,99,390], [130,359,225,390],
  [59,402,99,427], [130,402,225,427],
];
const colors = ["#e7946e", "#69ada3", "#e8bb67", "#79a3bb", "#cd8982"];
const trees = [
  [19,78], [27,84], [22,233], [23,323], [18,333], [25,395], [135,247], [132,262],
  [334,78], [346,84], [352,160], [327,312], [346,320], [347,406], [337,416],
  [265,395], [279,413], [263,388], [343,353], [320,247], [332,241], [216,257],
  [67,175], [143,73], [209,171], [151,374], [158,380], [329,183],
];

function ShopBlock({ bounds, index }: { bounds: number[]; index: number }) {
  const [x,y,end,bottom] = bounds;
  const width = end - x, height = bottom - y;
  const columns = Math.round(width / 18), rows = Math.round(height / 19);
  const w = width / columns, h = height / rows;
  return <g transform={`translate(${x} ${y})`}>
    <rect x="-3" y="-3" width={width+6} height={height+7} rx="6" fill="#e7d9bf"/>
    {Array.from({length:columns*rows}, (_, i) =>
      <g key={i} transform={`translate(${i%columns*w} ${Math.floor(i/columns)*h}) scale(${w/20} ${h/20})`}
        color={colors[(index*2+i*3+Math.floor(i/columns))%colors.length]}>
        <use href="#osaek-shop"/>
      </g>)}
  </g>;
}

const Blocks = memo(function Blocks() {
  return <>
    <defs>
      <pattern id="osaek-neighborhood" width="68" height="54" patternUnits="userSpaceOnUse">
        <rect width="68" height="54" fill="#e9eddb"/>
        <path d="M5 0V54M0 48H68" stroke="#fffbef" strokeWidth="5"/>
        <g fill="#d6dcca" stroke="#c9d3c0" strokeWidth="1">
          <rect x="12" y="5" width="27" height="15" rx="4"/>
          <rect x="44" y="6" width="18" height="33" rx="3"/>
          <rect x="12" y="25" width="27" height="15" rx="3"/>
        </g>
        <circle cx="41" cy="23" r="4" fill="#b1cf9c"/>
      </pattern>
      <linearGradient id="osaek-shadow" x1="0" y1="0" x2=".25" y2="1">
        <stop stopColor="white" stopOpacity=".35"/>
        <stop offset=".55" stopColor="white" stopOpacity=".02"/>
        <stop offset="1" stopColor="#703f28" stopOpacity=".16"/>
      </linearGradient>
      <radialGradient id="osaek-canopy" cx=".35" cy=".22" r=".8">
        <stop stopColor="#b9d681"/><stop offset=".7" stopColor="#80b56c"/><stop offset="1" stopColor="#519363"/>
      </radialGradient>
      <g id="osaek-tree">
        <ellipse cx="1.5" cy="3" rx="6" ry="5" fill="#314f3733"/>
        <circle r="6.3" fill="url(#osaek-canopy)"/>
        <path d="M-4 -1Q-3 -4 0 -4" stroke="#f7ffe4" strokeWidth="1.2" strokeOpacity=".5" strokeLinecap="round" fill="none"/>
      </g>
      <g id="osaek-shop">
        <rect x="1.3" y="3" width="18.6" height="17" rx="2.8" fill="#95532144"/>
        <rect x=".6" y=".7" width="18.6" height="17.5" rx="2.8" fill="currentColor"/>
        <rect x="1" y=".8" width="17.8" height="12.4" rx="2.4" fill="url(#osaek-shadow)"/>
        <path d="M3 3H16" stroke="white" strokeWidth="1.6" strokeOpacity=".32" strokeLinecap="round"/>
        <path d="M1 14H19" stroke="#fff9db" strokeWidth="5" strokeDasharray="3 3"/>
        <path d="M1 17H19" stroke="#774827" strokeWidth="1" strokeOpacity=".2"/>
      </g>
      <g id="osaek-car">
        <rect x="-4" y="-7" height="14" width="8" rx="2" fill="currentColor"/>
        <rect x="-3" y="-4" height="8" width="6" rx="1.5" fill="#34566b"/>
        <rect x="-3" y="-2" height="5" width="6" rx="1" fill="currentColor"/>
      </g>
      <g id="osaek-parking">
        <rect x="-24" y="-16" width="48" height="34" rx="5" fill="#a5bdca"/>
        <path d="M-20 12V-13M-10 -13V12M0 12V-13M10 -13V12M20 12V-13" stroke="#eff7f8" strokeWidth="1.2"/>
        <use href="#osaek-car" x="-15" color="#fef6df"/><use href="#osaek-car" x="-5" color="#d05b45"/>
        <use href="#osaek-car" x="15" color="#5c8996"/>
      </g>
    </defs>
    <rect x="-740" y="-700" width="1880" height="1880" fill="url(#osaek-neighborhood)"/>
    <rect x="49" y="40" width="320" height="404" fill="#fbf5de"/>
    <path d="M-740 444H1140 M48 -700V1180 M-740 40H1140 M368 -700V1180" stroke="#fafff6" strokeWidth="23"/>
    <path d="M-740 444H1140 M48 -700V1180 M-740 40H1140 M368 -700V1180" stroke="#a1b5b4" strokeWidth="17"/>
    <path d="M-740 444H1140 M48 -700V1180 M-740 40H1140 M368 -700V1180" stroke="#fffae4" strokeWidth="1.5" strokeDasharray="8 5"/>
    {[116,210,302,444].map(y=>
      <path key={y} d={`M40 ${y-11}H56`} stroke="#fff" strokeWidth="6" strokeDasharray="2 1.5"/>)}
    {[114,240].map(x=>
      <path key={x} d={`M${x} 436V452`} stroke="#fff" strokeWidth="7" strokeDasharray="2 1.5"/>)}
    <path d="M54 353H235M54 396H235M54 157H235M177 210V302" stroke="#ecddc3" strokeWidth="6"/>
    <rect x="250" y="316" width="102" height="107" rx="11" fill="#bddca6"/>
    <rect x="261" y="380" width="74" height="28" rx="9" fill="#ecce94" stroke="#ffefca" strokeWidth="2"/>
    <rect x="271" y="338" width="58" height="34" rx="5" fill="#857259" opacity=".35"/>
    <rect x="269" y="336" width="58" height="33" rx="4" fill="#fbe6bb"/>
    <path d="M275 356H321M275 362H321" stroke="#4c869b" strokeWidth="4" strokeDasharray="5 3"/>
    <rect x="266" y="333" width="64" height="18" rx="4" fill="#f0ac44"/>
    <circle cx="298" cy="338" r="8" fill="#fff9df" stroke="#986242" strokeWidth="2"/>
    <path d="M298 333V338L301 340" stroke="#694a2a" strokeWidth="1.4" strokeLinecap="round" fill="none"/>
    <use href="#osaek-parking" x="288" y="68"/>
    <use href="#osaek-parking" x="165" y="269"/>
    <rect x="271" y="283" width="48" height="42" rx="7" fill="#5b998f"/>
    <rect x="273" y="281" width="44" height="39" rx="7" fill="#9ecfba"/>
    {roofs.map((bounds,index)=><ShopBlock key={index} bounds={bounds} index={index}/>)}
    {trees.map(([x,y],i)=><use key={i} x={x} y={y} href="#osaek-tree"/>)}
  </>;
});

export const MarketDrawing = memo(function MarketDrawing({ active, onLane }: {
  active?: string; onLane: (key:string)=>void;
}) {
  return <svg viewBox="0 0 400 480" width="100%" height="100%" preserveAspectRatio="none"
    aria-hidden="true" focusable="false" style={{ display: "block", overflow: "visible" }}>
    <Blocks/>
    {[...lanes].sort((a,b)=>Number(a.id===active)-Number(b.id===active)).map(lane=>{
      const selected = active === lane.id;
      return <g key={lane.id} fill="none" strokeLinecap="round" strokeLinejoin="round"
        opacity={!active || selected ? 1 : .46} onClick={()=>onLane(lane.id)} style={{ cursor:"pointer" }}>
        <path d={lane.path} stroke="#fff9e8" strokeWidth="20"/>
        {selected && <path d={lane.path} stroke={lane.tone} strokeWidth="19"/>}
        <path d={lane.path} stroke={lane.color} strokeWidth="14"/>
        <path d={lane.path} stroke="white" strokeOpacity=".8" strokeWidth="2.2" strokeDasharray="3 6"/>
        <path d={lane.path} stroke="transparent" strokeWidth="28" vectorEffect="non-scaling-stroke"/>
      </g>;
    })}
  </svg>;
});
