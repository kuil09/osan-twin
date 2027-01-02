import { haversineM } from "@/lib/format";
import { DAY_MS, seoulDay } from "@/lib/service-day";
import type { HomeMarker } from "@/components/CityMap";
import type { Anchor, GuideView, Service } from "./guide";

type DayKey="weekday"|"saturday"|"sunday"|"holiday";
export type Hours=Record<DayKey,string|null>;
type Common={id:string; name:string; lat:number|null; lon:number|null; address:string; asOf:string; detail?:string; phone?:string};
export type ServiceRow=Common & (
  | {service:"kiosk"; coordinateBasis:string; documents:{registry:boolean}; accessibility:string[]; hours:Hours; hoursNote?:string}
  | {service:"shelter"; location:string; lookupUrl:string; designated:string}
  | {service:"charger"; hours:Hours; manager?:string; capacity:number|null; air:boolean|null; mobile:boolean|null}
  | {service:"care"}
  | {service:"inspection"; kind:string; services:string[]; hoursText?:string; guideUrl:string}
  | {service:"ice"; lengthM:number; points:{id:string; lat:number; lon:number; label:string}[]}
  | {service:"grit"; count:number}
  | {service:"yellow"; crossingCoincident:boolean; roadAngle:number; roads:string[]; nearbySchools:{name:string;meters:number}[]}
);
type Mobility=typeof import("./daily.json")["mobility"][number];
export type Catalog={kind:Service; rows:ServiceRow[]; mobility?:Mobility};
export type ServiceMarker=HomeMarker & { service:Service; roadAngle?:number };
export type ServiceGroup={
  title:string; items:ServiceRow[]; markers:ServiceMarker[]; distance?:number;
};

// A category opens at most one local, content-hashed chunk. No resident data,
// coordinates, search terms or dates go into the URL of that request.
export async function loadCatalog(kind:Service):Promise<Catalog> {
  if (kind==="kiosk" || kind==="shelter") {
    const {default:data}=await import("./civic.json");
    if (kind==="kiosk") return {kind,rows:data.kiosks.map(row=>({...row,service:kind}))};
    return {kind,rows:data.shelters.map(row=>({...row,service:kind}))};
  }
  if (kind==="ice" || kind==="grit" || kind==="yellow") {
    const {default:data}=await import("./street.json");
    if(kind==="ice")return {kind,rows:data.ice.map(row=>({...row,service:kind}))};
    if(kind==="grit")return {kind,rows:data.grit.map(row=>({...row,service:kind}))};
    return {kind,rows:data.yellow.map(row=>({...row,service:kind}))};
  }
  const {default:data}=await import("./daily.json");
  if (kind==="charger") return {kind,rows:data.chargers.map(row=>({...row,service:kind})),mobility:data.mobility[0]};
  if (kind==="care") return {kind,rows:data.care.map(row=>({...row,service:kind}))};
  return {kind,rows:data.inspections.map(row=>({...row,service:kind}))};
}

export function visitDays(now:Date) {
  return Array.from({length:7},(_,i)=>{
    const day=seoulDay(new Date(now.getTime()+i*DAY_MS));
    const slot:DayKey=day.holiday ? "holiday" : day.weekday===6 ? "saturday" : day.weekday===7 ? "sunday" : "weekday";
    return {...day,slot};
  });
}
export type VisitDay=ReturnType<typeof visitDays>[number];

export function hoursFor(row:ServiceRow,day:VisitDay) {
  if (row.service!=="kiosk" && row.service!=="charger") return;
  // Only apply an exception explicitly published for this machine.
  if (row.service==="kiosk") {
    if (row.hoursNote==="휴일 미운영" && day.slot==="holiday") return "공휴일 휴무";
    if (row.hoursNote && /2.*4.*수요일 정기휴무/.test(row.hoursNote) &&
        day.weekday===3 && [2,4].includes(Math.ceil(day.dayOfMonth/7))) return "정기 휴무";
  }
  const time=row.hours[day.slot];
  return time==="00:00–24:00" ? "24시간" : time || undefined;
}
export function locationName(row:ServiceRow) {
  if (row.service==="charger") return row.name.replace(/^(오산시청)[12]$/,"$1");
  if (row.service==="kiosk") return row.name.replace(/ \((?:내부|외부|좌측|우측)\)$/,"");
  return row.name;
}

// Label only an unambiguous pair of sub-metre registrations. Base A/B on the
// full catalogue before search or distance sorting, without changing either row.
function gritPairs(rows:ServiceRow[]) {
  const bySite=new Map<string,ServiceRow[]>();
  for(const row of rows) {
    if(row.service!=="grit" || !row.name.trim() || !row.address.trim()) continue;
    const key=JSON.stringify([row.name,row.address]);
    const group=bySite.get(key);
    if(group) group.push(row);
    else bySite.set(key,[row]);
  }
  const pairs=new Map<string,"A"|"B">();
  for(const group of bySite.values()) {
    if(group.length!==2) continue;
    const [a,b]=group;
    if(a.id===b.id || a.lat==null || a.lon==null || b.lat==null || b.lon==null) continue;
    if(haversineM(a.lat,a.lon,b.lat,b.lon)<1) {
      const order=a.lon-b.lon || a.lat-b.lat || a.id.localeCompare(b.id);
      pairs.set(a.id,order<0?"A":"B");
      pairs.set(b.id,order<0?"B":"A");
    }
  }
  return pairs;
}

function markersFor(row:ServiceRow,gritPair?:ServiceMarker["gritPair"]):ServiceMarker[] {
  const base={kind:"life" as const,image:"",venue:true,service:row.service};
  if(row.service==="ice")return row.points.map(point=>({...base,...point,label:row.name+" "+point.label}));
  if (row.lat==null || row.lon==null) return [];
  return [{...base,id:row.id,lat:row.lat,lon:row.lon,label:locationName(row),
    ...(gritPair ? {gritPair} : {}),
    ...(row.service==="yellow" ? {roadAngle:row.roadAngle} : {})}];
}
function keyFor(row:ServiceRow) {
  // Two machines in one building can have different hours and entrances.
  if (row.service==="kiosk") return row.address.split(/[,（(]/)[0].trim();
  if (row.service==="charger" && row.lat!=null && row.lon!=null)
    return locationName(row)+"/"+row.lat+"/"+row.lon;
  return row.id;
}
const normalize=(value:string)=>value.replace(/\s/g,"").toLowerCase();
export function serviceGroups(rows:ServiceRow[], view:GuideView, anchor?:Anchor) {
  const groups=new Map<string,ServiceGroup>();
  const pairs=view.kind==="grit" ? gritPairs(rows) : undefined;
  const query=view.query?.trim() ?? "";
  const term=normalize(query);
  // Strip the city only at a word boundary so "오산시청" stays a facility.
  const street=normalize(query.replace(/^(?:경기도?\s+)?오산시(?:\s+|$)/,""));
  for (const row of rows) {
    if (view.filter==="registry" && (row.service!=="kiosk" || !row.documents.registry)) continue;
    if (view.filter==="air" && (row.service!=="charger" || !row.air)) continue;
    if (view.filter==="taxi" && (row.service!=="inspection" || !row.services.some(v=>v.includes("택시미터")))) continue;
    if (street && !normalize(row.address.replace(/^경기도 오산시\s*/,"")).includes(street) &&
        ![row.name,row.detail ?? ""].some(v=>normalize(v).includes(term)) &&
        !(row.service==="yellow" && (row.roads.some(road=>normalize(road).includes(street)) ||
          row.nearbySchools.some(school=>normalize(school.name).includes(street))))) continue;
    const key=keyFor(row);
    const prev=groups.get(key);
    if (prev) {prev.items.push(row);continue}
    const pair=pairs?.get(row.id);
    const title=pair ? row.name+" · 등록 지점 "+pair : locationName(row);
    const markers=markersFor(row,pair);
    const metres=(p:ServiceMarker)=>anchor ? haversineM(anchor.lat,anchor.lon,p.lat,p.lon) : Infinity;
    if (anchor) markers.sort((a,b)=>metres(a)-metres(b));
    groups.set(key,{title,items:[row],markers,
      distance:anchor && markers.length ? Math.round(metres(markers[0])) : undefined});
  }
  return Array.from(groups.values()).sort((a,b)=>
    (a.distance ?? Infinity)-(b.distance ?? Infinity) || a.title.localeCompare(b.title,"ko"));
}

export function findService(groups:ServiceGroup[],point?:string) {
  return point ? groups.find(g=>g.items.some(i=>i.id===point) || g.markers.some(m=>m.id===point)) : undefined;
}

// Frame a useful neighbourhood on the compact map. A city-wide fit would
// collapse most labels into one cluster on a phone. Detail uses the exact point.
export function serviceOverview(markers:ServiceMarker[],anchor?:Anchor) {
  if(!markers.length)return;
  if(markers.length===1)return {...markers[0],serviceRadius:730};
  function middle(items:{lat:number;lon:number}[]) {
    return {
      lat:items.reduce((sum,p)=>sum+p.lat,0)/items.length,
      lon:items.reduce((sum,p)=>sum+p.lon,0)/items.length,
    };
  }
  const focus=anchor ?? middle(markers);
  const distance=(p:ServiceMarker)=>haversineM(focus.lat,focus.lon,p.lat,p.lon);
  const near=[...markers].sort((a,b)=>distance(a)-distance(b)).slice(0,5);
  const centre=middle(near);
  const range=Math.max(...near.map(p=>haversineM(centre.lat,centre.lon,p.lat,p.lon)));
  return {...centre,serviceRadius:Math.max(940,Math.min(7600,range*4.1))};
}
