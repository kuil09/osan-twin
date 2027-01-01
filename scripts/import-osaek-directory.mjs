// node --experimental-strip-types scripts/import-osaek-directory.mjs [--write]
// Verify the public projection, without downloading a secret or sending any
// personal information. Optionally use the same official key as the server.
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { checkStoreList, directoryEntry, makeStoreList, reviewDirectory, unsafePayText } from "../src/lib/live/osaek-directory.ts";
import { readRegister, activeMerchant } from "../src/lib/live/osaek-register.ts";
import { haversineM } from "../src/lib/format.ts";
import { pointInRing } from "../src/lib/map/project.ts";

const load=relative=>JSON.parse(readFileSync(new URL(relative,import.meta.url),"utf8"));
const areas=load("../src/lib/map/district-boundaries.json").features.flatMap(({properties,geometry})=>
  geometry.coordinates.map(polygon=>({dong:properties.name,rings:polygon.map(ring=>ring.map(([x,z])=>({x,z})))})));
const complexes=load("../data/apt_profiles.json").complexes;
const output=new URL("../src/lib/live/osaek-reviewed.json",import.meta.url);
export const district=(x,z)=>areas.find(({rings:[outer,...holes]})=>
  pointInRing(x,z,outer) && !holes.some(h=>pointInRing(x,z,h)))?.dong ?? "";

function checkKeys(obj,required,extras=[]) {
  if (!obj || required.some(k=>!Object.hasOwn(obj,k)) ||
    Object.keys(obj).some(k=>!required.includes(k) && !extras.includes(k)))
    throw Error("공개 명부의 필드가 달라졌습니다.");
}

export function verifyDirectory(feed) {
  checkKeys(feed,["items","registrations","asOf"]);
  if (!/^20\d{2}-\d\d-\d\d$/.test(feed.asOf) || new Date(feed.asOf).toISOString().slice(0,10)!==feed.asOf)
    throw Error("API 조회일을 확인하세요.");
  const unique=new Set();
  const legal=new Set(load("../src/lib/home-addresses.json").rows.map(r=>r.lot.split(" ")[0]));
  for (const item of feed.items) {
    checkKeys(item,["name","address","industry","legal"],["point","multiple"]);
    const {name,address,industry,point}=item;
    const id=JSON.stringify([name,address]).replace(/\s/g,"").toUpperCase();
    if (!name || !legal.has(item.legal) || !/^[가-힣a-zA-Z0-9·.]+(?:로|길) \d+(?:-\d+)?$/.test(address) ||
       (Object.hasOwn(item,"multiple") && item.multiple!==true) ||
       unsafePayText(name) || unsafePayText(industry) || unique.has(id))
      throw Error("상호와 도로명, 공개 범위, 중복을 확인하세요.");
    unique.add(id);
    if (point) {
      checkKeys(point,["lat","lon","dong"],["complex"]);
      if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon) || !point.dong || district(point.lon,point.lat)!==point.dong)
        throw Error("행정동과 좌표를 확인하세요.");
      if (point.complex && !complexes.some(p=>p.name===point.complex &&
        p.coord_source==="exact_road_match" && p.beopjeong_dong===item.legal &&
        p.address.split(/[,(]/)[0].trim()===address && p.haengjeong_dong===point.dong &&
        +p.lat.toFixed(6)===point.lat && +p.lon.toFixed(6)===point.lon))
        throw Error("단지와 대표 위치를 대조하세요.");
    }
  }
  return checkStoreList(feed);
}

export function prepareReview(source) {
  return verifyDirectory(reviewDirectory(verifyDirectory(source),complexes,district));
}

export function serialize(feed) {
  return '{"asOf":"'+feed.asOf+'","registrations":'+feed.registrations+',"items":[\n'+
    feed.items.map(row=>JSON.stringify(row)).join(",\n")+'\n]}\n';
}

async function main() {
  const args=process.argv.slice(2);
  if (args.some(arg=>!["--direct","--write"].includes(arg))) throw Error("지원 옵션은 --direct, --write입니다.");
  const today=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul"}).format(new Date());
  let feed;
  if (args.includes("--direct")) {
    const {count,active}=await readRegister(process.env.GG_OPENAPI_KEY,{project:row=>directoryEntry(row,activeMerchant)});
    const rows=makeStoreList(active,load("../src/lib/home-addresses.json").rows,district,haversineM);
    feed=prepareReview({asOf:today,registrations:count,items:rows});
  } else {
    const response=await fetch("https://osan-twin.vercel.app/api/osaek-pay",{redirect:"error",signal:AbortSignal.timeout(55000)});
    if (!response.ok) throw Error("가맹점 조회에 실패했습니다.");
    const publicFeed=await response.json();
    const {asOf,registrations,items}=publicFeed;
    if (publicFeed.stale || publicFeed.archived || asOf!==today) throw Error("이전 저장본을 새 조회로 사용할 수 없습니다.");
    feed=prepareReview({asOf,registrations,items});
  }
  const old=load("../src/lib/live/osaek-reviewed.json");
  const index=rows=>new Map(rows.map(r=>[JSON.stringify([r.name,r.address]),r]));
  const before=index(old.items),after=index(feed.items);
  const added=[...after.keys()].filter(k=>!before.has(k)).length;
  const removed=[...before.keys()].filter(k=>!after.has(k)).length;
  const changed=[...after].filter(([k,v])=>before.has(k) && !isDeepStrictEqual(before.get(k),v)).length;
  console.log({asOf:feed.asOf,registrations:feed.registrations,places:feed.items.length,
    mapped:feed.items.filter(p=>p.point).length,complexes:feed.items.filter(p=>p.point?.complex).length,added,removed,changed});
  if (feed.asOf<old.asOf || added+removed+changed>old.items.length*.15) throw Error("변동 폭과 공식 자료를 대조하세요.");
  if (args.includes("--write")) writeFileSync(output,serialize(feed));
}
if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) await main();
