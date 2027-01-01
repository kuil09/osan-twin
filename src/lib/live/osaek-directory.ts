import type { GgMerchant } from "./osaek-register";

type Point = { lat:number; lon:number };
export type PayAddress = Point & { road:string; lot:string };
type Building = Point & { dong:string };
export type RegisteredStore = {
  name:string;
  address:string;
  industry:string;
  legal:string;
  point?:Building;
  multiple?:boolean;
};
export type PayFeed = {
  asOf:string;
  registrations:number;
  items:RegisteredStore[];
};
export type RegisterEntry = {
  name:string;
  address:string;
  industry:string;
  legal:string;
  lat:number;
  lon:number;
};

const ordering = new Intl.Collator("ko",{ numeric:true });
const normalize = (s:string) => s.normalize("NFC").trim().replace(/\s+/g," ");
const key = (s:string) => normalize(s).toUpperCase().replace(/\s/g,"");
const unsafe = /[\uFFFD\u0000-\u001F]|https?:\/\/|@|(?:01[016789]|0\d{1,2})[-. ]?\d{3,4}[-. ]?\d{4}|\d{3}-\d{2}-\d{5}|\d{7,}/i;
const lotDong = (s:unknown) => typeof s==="string" ?
  /^(?:(?:경기(?:도)?\s+)?오산시\s+)?([가-힣]{1,8}동)(?:\s|$)/.exec(s.trim())?.[1] ?? "" : "";
const street = /^(?:경기(?:도)?\s+오산시\s+)?([가-힣a-zA-Z0-9·.]+(?:로|길))\s*(\d+(?:-\d+)?)(?=$|[\s,(])(?!\s*-)/;

// Only publish the street and building number. Do not expose registration
// numbers, parcel numbers, residential units, private phones or contact data.
export function directoryEntry(row:GgMerchant, active:(row:GgMerchant)=>{name:string;address:string}|undefined):RegisterEntry|undefined {
  const merchant = active(row);
  if (!merchant) return;
  for (const field of ["INDUTYPE_NM","REFINE_WGS84_LAT","REFINE_WGS84_LOGT","REFINE_LOTNO_ADDR"])
    if (!Object.hasOwn(row,field)) throw Error("가맹점 목록의 열을 확인하세요.");
  const parsed = street.exec(merchant.address);
  const name = normalize(merchant.name);
  if (!parsed || name.length>100 || !/[a-z가-힣0-9]/i.test(name) || unsafe.test(name)) return;
  const industry = typeof row.INDUTYPE_NM==="string" ? normalize(row.INDUTYPE_NM) : "";
  return {
    name, address:parsed[1]+" "+parsed[2], industry:industry.length<=60 && !unsafe.test(industry) ? industry : "",
    legal:lotDong(row.REFINE_LOTNO_ADDR),
    lat:Number(row.REFINE_WGS84_LAT)||0, lon:Number(row.REFINE_WGS84_LOGT)||0,
  };
}

type CheckArea = (lon:number,lat:number)=>string;
type Meters = (lat:number,lon:number,lat2:number,lon2:number)=>number;

function building(p:Point, district:CheckArea):Building|undefined {
  if (!(p.lat>37 && p.lat<37.3 && p.lon>126.9 && p.lon<127.3)) return;
  const lat = +p.lat.toFixed(6), lon = +p.lon.toFixed(6);
  const dong = district(lon,lat);
  if (dong) return {lat,lon,dong};
}

// The provincial coordinates point to a building, not an individual payment terminal.
// Missing and inconsistent coordinates are handled differently. A conflict is
// never resolved by choosing whichever point happens to be closer to a home.
export function makeStoreList(entries:readonly RegisterEntry[], addresses:readonly PayAddress[], district:CheckArea, distance:Meters) {
  const byRoad = new Map(addresses.map(p=>[key(p.road),p]));
  const seen = new Map<string,RegisteredStore>();
  for (const entry of entries) {
    const {name,address,industry}=entry;
    const road = key(address);
    const id = JSON.stringify([key(name),road]);
    const local = byRoad.get(road);
    const legal = entry.legal || lotDong(local?.lot);
    const mark = building(entry,district);
    const known = local && building(local,district);
    const conflict = !!(entry.legal && local?.lot && lotDong(local.lot) && entry.legal!==lotDong(local.lot)) ||
      !!(mark && known && distance(mark.lat,mark.lon,known.lat,known.lon)>150);
    const point = conflict ? undefined : mark ?? known;
    const prior = seen.get(id);
    if (prior) {
      prior.multiple = true;
      if (prior.industry!==industry) prior.industry="";
      if (prior.legal!==legal) prior.legal="";
      if (!prior.point || !point || prior.point.dong!==point.dong ||
          distance(prior.point.lat,prior.point.lon,point.lat,point.lon)>30) delete prior.point;
      continue;
    }
    seen.set(id,{name,address,industry,legal,...(point && {point})});
  }
  return [...seen.values()].sort((a,b)=>ordering.compare(a.name,b.name)||ordering.compare(a.address,b.address));
}

export function checkStoreList(feed:PayFeed) {
  const n=feed.items.length;
  if (!Number.isSafeInteger(feed.registrations) || feed.registrations<5000 || feed.registrations>12000 ||
    n<feed.registrations*.65 || n>feed.registrations || feed.items.filter(s=>s.point).length<n*.8 ||
    feed.items.filter(s=>s.industry).length<n*.75 || new Set(feed.items.map(s=>s.point?.dong).filter(Boolean)).size!==8)
    throw Error("오산시 가맹점 수·업종·위치 대조가 필요합니다.");
  return feed;
}
