import type { NearbyPlace } from "./nearby";
import { HOME_RADIUS_M, homeDistance } from "./home-range";
import { activity, hourText, openState, type HoursMap } from "./live/hours";
import { seoulDay } from "./service-day";

type TimePlace = {kind:string; hours?:HoursMap; breaks?:HoursMap; open:boolean|null; activity?:NearbyPlace["activity"]};
type PublicPlace = Omit<NearbyPlace,"kind"|"dist_m"|"source"|"checked_at"> & {kind:"clinic"|"pharmacy"|"library"};
export type MedicalBatch = {generated_at?:string; items:PublicPlace[]};
const medical = (p:TimePlace) => p.kind==="clinic" || p.kind==="pharmacy";

// The map already requests the public directory. Reuse its per-site clock,
// not the first 36 nearby map candidates or a second location query.
export function homeHealth(home:{lat:number;lon:number}, batch:MedicalBatch|null, nearby:NearbyPlace[]) {
  const rows = new Map<string,NearbyPlace>();
  if (!batch?.items.some(medical)) for (const item of nearby) if (medical(item)) rows.set(item.id,item);
  for (const item of batch?.items ?? []) {
    if (!medical(item)) continue;
    const dist = homeDistance(home,item);
    if (dist>HOME_RADIUS_M) {rows.delete(item.id);continue}
    rows.set(item.id,{...item,dist_m:Math.round(dist),source:"국립중앙의료원",checked_at:batch?.generated_at ?? ""});
  }
  return [...rows.values()].sort((a,b)=>(a.dist_m ?? Infinity)-(b.dist_m ?? Infinity));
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
    if (!medical(place) || !healthTime(place,when,plan).available) continue;
    if(place.kind==="clinic")clinics++;
    else pharmacies++;
  }
  if(plan)return [clinics>0 && "진료 "+clinics+"곳",pharmacies>0 && "약국 "+pharmacies+"곳"].filter(Boolean).join(" · ") || "내일 시간표와 전화번호";
  return [clinics>0 && "진료 중 "+clinics+"곳",pharmacies>0 && "영업 중 "+pharmacies+"곳"].filter(Boolean).join(" · ") || "집 근처 위치와 운영시간";
}
