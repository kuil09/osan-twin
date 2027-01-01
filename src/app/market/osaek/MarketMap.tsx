import { useMemo, type CSSProperties } from "react";
import { facilities, lanes, project, type Building, type Facility, type Point } from "./guide";
import { MarketDrawing } from "./MarketDrawing";
import { maxZoom, useMapCamera } from "./useMapCamera";
import s from "./market.module.css";

type Box = Point & { w: number; h: number };
const collide = (a: Box, b: Box) =>
  Math.abs(a.x-b.x) < (a.w+b.w)/2 + 3 && Math.abs(a.y-b.y) < (a.h+b.h)/2 + 3;
const facilityPoints = facilities.map(f => ({...f,...project(f)}));
function at(p: Point, tone?: string): CSSProperties {
  return {left:p.x,top:p.y,"--sign":tone} as CSSProperties;
}

export function MarketMap({lane, facility, building, visit, matching, choose, expanded}: {
  lane?: string; facility?: Facility; building?: Building; visit: boolean; expanded: boolean;
  matching: Building[]; choose: (key: string) => void;
}) {
  const focus = useMemo(()=> building ?? (facility && project(facility)),[building,facility]);
  const {size, frame, zoom, zoomBy, reset, recenter, handlers} = useMapCamera(expanded,focus,lane);
  const { width, height } = size;
  const point = (p:Point) => ({ x:frame.left+p.x*frame.width/400, y:frame.top+p.y*frame.height/480 });
  const detail = zoom >= 1.55;
  const compact = height < 364 || width < 384;
  const overview = zoom === 1;
  const tight = compact && overview;
  const occupied: Box[] = [
    {x:width-(width<780?28:35),y:height-76,w:44,h:136},
    {x:tight?92:103,y:height-(tight?10:14),w:tight?178:198,h:tight?16:20},
    {x:21,y:26,w:32,h:46},
  ];
  function place(p:Point,w:number,h:number) {
    const box = {...p,w,h};
    if (p.x<w/2+1 || p.x>width-w/2-1 || p.y<h/2+1 || p.y>height-h/2-1 ||
      occupied.some(previous=>collide(previous,box))) return false;
    occupied.push(box);
    return true;
  }
  const choice = building && lanes.find(l=>l.id===building.lane);
  const selected = building && !overview && point(building);
  const selectionLabel = building && (choice ? choice.name + " " : "") + building.address.split(" ")[1];
  if (selected) selected.y-=27;
  const showSelection = building && selected && place(selected,choice?104:61,55);
  let activeVisible = Boolean(showSelection);
  const signs = facilityPoints.map(f => {
    if (f.id.startsWith("bus") && !visit && facility?.id!==f.id) return null;
    const p = point(f);
    const active = facility?.id===f.id;
    if (overview && f.id==="p1") {
      // Float the sign above the cars, leaving the yellow street visible.
      p.y=Math.min(p.y-8,point({x:177,y:302}).y-(tight ? 38 : 42));
    }
    if (tight && f.id==="center") p.x=Math.min(p.x,width-77);
    const wc = f.toilet && visit;
    if (overview && f.id==="p2") p.y=Math.max(wc && tight ? 21 : 18,p.y-6);
    const bus = f.id.startsWith("bus");
    if (bus && overview) {
      // The number plates extend outside the west curb in the overview.
      p.x = Math.max(tight?24:28, Math.min(p.x-8,point({x:100,y:0}).x - (tight?56:68)));
    }
    if (!place(p,tight ? (bus?44:wc?41:35) : (wc?68:bus?52:39),tight ? (wc?37:29) : 33)) return null;
    if (active) activeVisible = true;
    return <button type="button" key={f.id} className={s.place} style={at(p,bus?"#22638a":"#164b65")}
      aria-label={f.symbol+(wc?" WC":"")+" · "+f.name+(bus?" "+f.access:"")+(f.toilet?" · 화장실":"")} aria-pressed={active}
      onClick={active ? recenter : ()=>choose(f.id)}>{f.symbol}{wc && <> <small>WC</small></>}</button>;
  });
  // The selected sign already recentres the map. Reserving a second button
  // here before placing it would hide the western addresses on small screens.
  const showRecenter = focus && !overview && !activeVisible && place({x:54,y:76},87,42);
  const labels = lanes.map(l => {
    const p=point(l);
    if (detail) {
      // Keep the name of a visible street in reach as its midpoint leaves the view.
      if (l.id==="red" || l.id==="green") p.y=Math.min(height-40,Math.max(35,p.y));
      else p.x=Math.min(width-52,Math.max(52,p.x));
    }
    if (tight) {
      if (l.id==="areum" || l.id==="moms") p.x=Math.min(p.x,width-96);
      if (l.id==="moms") p.y=Math.max(58,p.y);
      if (l.id==="red" || l.id==="green") p.y=point({x:0,y:397}).y;
    }
    const w = l.name.length*(tight?11:13)+(tight?16:23);
    if (!place(p,w,tight?28:32)) return null;
    return <button type="button" key={l.id} className={s.laneSign} style={at(p,l.tone)}
      onClick={()=>choose(l.id)} aria-pressed={lane===l.id}>{l.name}</button>;
  });
  const landmarks = [
    {x:303,y:411,name:"성호초"}, {x:217,y:446,name:"성호대로"},
    {x:46,y:370,name:"오산로"}, {x:185,y:40,name:"오산로300번길"},
  ].map(l => {
    const p = point(l);
    if (!place(p,l.name.length*11+6,18)) return null;
    return <span key={l.name} className={s.landmark} style={at(p)}>{l.name}</span>;
  });
  // At high zoom, number plates refer to road-address buildings, never
  // invented stall or gate numbers. The list remains available at every zoom.
  const numbers = detail && !visit && matching.map(b=>({b,p:point(b)}))
    .filter(({b,p})=>b.id!==building?.id && p.x>0 && p.x<width && p.y>0 && p.y<height)
    .sort((a,b)=>Math.hypot(a.p.x-width/2,a.p.y-height/2)-Math.hypot(b.p.x-width/2,b.p.y-height/2))
    .map(({b,p}) => {
      const number = b.address.split(" ")[1];
      if (p.x>width-83 && p.y>height-176) return null;
      if (!place(p,Math.max(40,number.length*7+14),40)) return null;
      return <button key={b.id} type="button" className={s.number} style={at(p,lanes.find(l=>l.id===b.lane)?.tone)}
        aria-label={b.address+" 점포 "+b.shops.length+"곳"} title={b.address} onClick={()=>choose(b.id)}>{number}</button>;
    });

  return <section className={s.map} aria-label="오색시장 골목 지도">
    <div className={s.surface} data-compact={tight || undefined} role="group" aria-label="골목과 건물 선택. 더하기와 빼기 키로 확대하거나 축소하고 방향키로 이동할 수 있어요."
      tabIndex={0} {...handlers}>
      <div className={s.paper} style={frame}>
        <MarketDrawing detail={detail} focus={focus} active={lane==="edge"?undefined:lane} onLane={choose}/>
      </div>
      {labels}{signs}{landmarks}{numbers}
      {showSelection && <button type="button" className={s.chosen} style={at(selected,choice?.tone)}
        aria-label={selectionLabel+" · "+building.address+" 위치로 다시 맞추기"} onClick={recenter}>
        <span>{selectionLabel}</span>
      </button>}
    </div>
    <span className={s.north} title="위쪽이 북쪽">북</span>
    <div className={s.zoom}>
      <button type="button" aria-label="지도 확대" disabled={zoom>=maxZoom} onClick={()=>zoomBy(1.6)}>+</button>
      <button type="button" aria-label="지도 축소" disabled={zoom===1} onClick={()=>zoomBy(1/1.6)}>−</button>
      <button type="button" aria-label="지도 전체 보기" onClick={reset}>
        <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
          <path d="M3 9V4H8M16 4H21V9M21 15V20H16M8 20H3V15" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round"/>
        </svg>
      </button>
    </div>
    {showRecenter && <button type="button" className={s.recenter} onClick={recenter}>선택 위치로</button>}
    <span className={s.scale}>{detail && !visit ? "숫자는 건물번호" : "골목 안내도 · 실제 거리와 차이가 있어요"}</span>
  </section>;
}
