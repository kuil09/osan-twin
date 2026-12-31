import { haversineM } from "./format";
import { courseTitle,isCourse,applicationTiming,waitlistFor,eventSessions,onMilestone,validMilestones,milestoneLabel,type DatedNotice } from "./life-timing";
import type { LifeRecord } from "./local-data";
import type { NearbyPlace } from "./nearby";
import { activity, openState } from "./live/hours";

export type ShopWithHours = LifeRecord & Pick<NearbyPlace, "hours" | "breaks">;

export const HOME_RADIUS_M = 900;
export const SHOP_RADIUS_M = 2000;
type Point = {lat:number; lon:number};
type Home = Point & {dong:string};
type Located = {lat:number|null; lon:number|null};

export function homeDistance(home:Point, item:Located) {
  if (item.lat == null || item.lon == null || !Number.isFinite(item.lat) || !Number.isFinite(item.lon)) return Infinity;
  return haversineM(home.lat, home.lon, item.lat, item.lon);
}

export function shopListing(shop:ShopWithHours, distance:number, at?:Date): NearbyPlace {
  const state = shop.hours && openState(shop.hours, at, shop.breaks);
  return {
    id:shop.id, kind:"shop", name:shop.title, addr:shop.address, tel:shop.phone || undefined,
    lat:shop.lat, lon:shop.lon, dist_m:Math.round(distance),
    open:state?.open ?? null, closing_soon:state?.closingSoon ?? false, closes_at:state?.closesAt ?? null,
    hours_text:shop.hours_text, hours:shop.hours, breaks:shop.breaks, activity:state && activity(state,"shop"),
    traits:shop.traits, child_ok:shop.child_ok, source:shop.source, url:shop.url,
    checked_at:shop.checked_at, summary:shop.summary, profile:shop.profile,
  };
}

// Supplemental entries never become markers, news anchors or live feed inputs.
export function shopDirectory(home:Point, primary:NearbyPlace[], extra:readonly ShopWithHours[]) {
  const items = new Map<string,NearbyPlace>();
  for (const shop of primary) {
    const distance=homeDistance(home,shop);
    if (distance<=SHOP_RADIUS_M) items.set(shop.id,{...shop,dist_m:Math.round(distance)});
  }
  for (const shop of extra) {
    const distance=homeDistance(home,shop);
    if (distance<=SHOP_RADIUS_M && !items.has(shop.id)) items.set(shop.id,shopListing(shop,distance));
  }
  return [...items.values()].sort((a,b)=>a.dist_m!-b.dist_m! || a.name.localeCompare(b.name,"ko"));
}

type LocalItem = Located & DatedNotice & {highlights?:{day:string;label:string}[]; end?:string|null;dong:string; kind:string; title:string; category?:string; start:string|null;
  deadline:string|null; apply_from?:string|null; apply_at?:string|null; deadline_at?:string|null};

export function locationMatch(home:Home,item:Located & {dong:string}) {
  const city = /^(오산시(?: 전체| 전역)?|전역|전체)$/.test(item.dong);
  const same = !!home.dong && item.dong?.split(/[·,/\s()]+/).includes(home.dong);
  const distance = homeDistance(home,item);
  const rank = city ? 2 : distance<=HOME_RADIUS_M ? 0 : same ? 1 : 3;
  return {rank,distance};
}

export function orderForHome<T extends LocalItem>(home:Home, events:T[]) {
  return events.map(item=>({item,...locationMatch(home,item)}))
    .sort((a,b)=>a.rank-b.rank || (a.rank<2 ? a.distance-b.distance : 0)).map(entry=>entry.item);
}

export function tomorrowNotice<T extends LocalItem>(home:Home, events:T[], date:string) {
  const candidates=events.flatMap(source=>{
    const point=validMilestones(source).find(m=>m.day===date);
    const waiting=waitlistFor(source);
    const sessions=eventSessions(source,date);
    const item=point ? onMilestone(source,point) : waiting && waiting.deadline===date ? waiting :
      sessions.length ? {...source,session_day:date} : source;
    if (!["event","program","change","road"].includes(item.kind)) return [];
    const {rank,distance}=locationMatch(home,item);
    if (rank===3) return [];
    const due=item.deadline?.slice(0,10)===date;
    const opening=item.apply_from?.slice(0,10)===date;
    const special=item.highlights?.find(h=>h.day===date && (!item.start || date>=item.start) && (!item.end || date<=item.end));
    const restriction=item.period_parts?.find(p=>p.restricted && p.start===date && date<=p.end &&
      (!item.start || item.start<=date) && (!item.end || date<=item.end));
    const course=isCourse(item) && item.start===date;
    if (!due && !opening && !special && !restriction && !sessions.length && item.start?.slice(0,10)!==date) return [];
    const times=applicationTiming(item);
    const action=item.category?.includes("공연") ? "예매" : item.kind==="change" ? "의견" : "신청";
    const first=sessions[0];
    const label=item.waiting ? ["대기 신청",times.opening+"–"+times.time] : due ? [action+" 마감",times.time] : opening ? [action+" 시작",times.opening] :
      item.event_label ? [milestoneLabel(item)] :
      first ? [first.label ?? (item.category?.includes("공연") ? "공연" : "내일 일정"),first.time] : special ? [special.label] :
      restriction ? [restriction.label+" 시작"] : course ? [item.community_term ? "강좌 운영 시작" : "수업 시작"] :
      [item.kind==="road" ? "통제 시작" : item.category?.includes("학사일정") ? "학교 일정" : "내일 일정"];
    // Nearby changes affect the next trip directly. An unrelated sign-up
    // deadline elsewhere in the same district should not displace them.
    const disrupted=rank===0 && ((item.event_label && !item.event_booking) || restriction);
    const priority=disrupted ? -1 : due ? 0 : opening || item.event_booking ? 1 : 2;
    const title=course && !due && !opening ? courseTitle(item) : item.title;
    const selected=special && !due && !opening && !first && !point ? {...item,highlight_day:date} : item;
    return [{item:title===item.title?selected:{...selected,title},rank,distance,exact:!!(item.event_label || first || special || restriction || course),priority,label:label.filter(Boolean).join(" ")}];
  });
  return candidates.sort((a,b)=>a.priority-b.priority || a.rank-b.rank || Number(b.exact)-Number(a.exact) || a.distance-b.distance)[0];
}
