import type { NearbyPlace } from "./nearby";
import { HOME_RADIUS_M, homeDistance } from "./home-range";
import { activity, hourText, openState, type HoursMap } from "./live/hours";
import { atLocalMinute } from "./live/schedule-clock";
import { seoulDay } from "./service-day";

type TimePlace = {kind:string; hours?:HoursMap; breaks?:HoursMap; open:boolean|null; activity?:NearbyPlace["activity"]};
type PublicPlace = Omit<NearbyPlace,"kind"|"dist_m"> & {kind:"clinic"|"pharmacy"|"library"};
export type MedicalBatch<T extends PublicPlace=PublicPlace> = {generated_at?:string; items:T[]};
export const isMedicalPlace = (p:{kind:string}) => p.kind==="clinic" || p.kind==="pharmacy";
type Point = {lat:number;lon:number};

// The two city lists refresh independently. A new response timestamp alone
// cannot make an older source current (for example, after a cold start).
export function mergeMedicalBatch<T extends PublicPlace>(
  previous:MedicalBatch<T>|null, incoming:MedicalBatch<T>|null, now=new Date(),
):MedicalBatch<T>|null {
  if (!previous?.items.length) return incoming;
  const kinds=["clinic","pharmacy"] as const;
  const older=(next:T, prior:T)=>(Date.parse(next.checked_at)||0)<(Date.parse(prior.checked_at)||0);
  // Minute ticks and normal refreshes already carry the whole directory.
  if (incoming && kinds.every(kind=>{
    const prior=previous.items.find(p=>p.kind===kind);
    if (!prior) return true;
    const next=incoming.items.find(p=>p.kind===kind);
    return next && !older(next,prior);
  })) return incoming;
  const offline=(p:T):T=>({...p,open:null,closing_soon:false,closes_at:null,
    activity:{tone:"unknown",text:""},
    ...(isMedicalPlace(p) ? {hours:undefined,breaks:undefined,tel:"",shareable:false} : {})});
  const items = incoming ? incoming.items.filter(p=>!isMedicalPlace(p))
    : previous.items.filter(p=>!isMedicalPlace(p)).map(offline);
  for (const kind of kinds) {
    const prior = previous.items.filter(p=>p.kind===kind);
    const next = incoming?.items.filter(p=>p.kind===kind) ?? [];
    if (!next.length) {
      // A failed read cannot restore a removed place via the nearby feed.
      items.push(...prior.map(offline));
    } else if (prior.length && older(next[0],prior[0])) {
      items.push(...prior.map(p=>atLocalMinute(p,now)));
    } else {
      items.push(...next);
    }
  }
  return {items,generated_at:incoming?.generated_at};
}

function located(item:PublicPlace,distance:number):NearbyPlace {
  return {...item,dist_m:Number.isFinite(distance) ? Math.round(distance) : null};
}

// Re-resolve a selection, including Back and direct links, without restricting
// it to the home radius. Missing from a complete list means unavailable.
export function currentMedicalPlace(place:NearbyPlace|null, batch:MedicalBatch|null, home?:Point) {
  if (!place || !isMedicalPlace(place) || !batch?.items.some(p=>p.kind===place.kind)) return place;
  const current=batch.items.find(p=>p.kind===place.kind && p.id===place.id);
  return current ? located(current,home ? homeDistance(home,current) : Infinity) : null;
}

export function homeHealth(home:Point, batch:MedicalBatch|null, nearby:NearbyPlace[]) {
  const covered = new Set<string>(batch?.items.map(p=>p.kind));
  const rows = nearby.filter(p=>isMedicalPlace(p) && !covered.has(p.kind));
  for (const item of batch?.items ?? []) {
    if (!isMedicalPlace(item)) continue;
    const distance=homeDistance(home,item);
    if (distance<=HOME_RADIUS_M) rows.push(located(item,distance));
  }
  return rows.sort((a,b)=>(a.dist_m ?? Infinity)-(b.dist_m ?? Infinity));
}

export function healthTime(place:TimePlace,when:Date,plan:boolean) {
  if (plan) {
    const slot=place.hours?.[seoulDay(when).day];
    const text=hourText(slot);
    return { available:!!text, text:text || (slot===null ? place.kind==="clinic"?"휴진":"휴무" : "") };
  }
  if (!place.hours) return {available:place.open===true,text:place.activity?.text || ""};
  const state=openState(place.hours,when,place.breaks);
  return { available:state.open===true, text:activity(state,place.kind).text };
}

export function healthSummary(places:TimePlace[],when:Date,plan:boolean) {
  let clinics=0,pharmacies=0;
  for (const place of places) {
    if (!isMedicalPlace(place) || !healthTime(place,when,plan).available) continue;
    if(place.kind==="clinic")clinics++;
    else pharmacies++;
  }
  if(plan)return [clinics>0 && "진료 "+clinics+"곳",pharmacies>0 && "약국 "+pharmacies+"곳"].filter(Boolean).join(" · ") || "내일 시간표와 전화번호";
  return [clinics>0 && "진료 중 "+clinics+"곳",pharmacies>0 && "영업 중 "+pharmacies+"곳"].filter(Boolean).join(" · ") || "집 근처 위치와 운영시간";
}
