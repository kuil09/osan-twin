import type { Apartment } from "./home-candidate";

export type AddressPoint = { road:string; lot:string; dong:string; lat:number; lon:number };
export type HomePin = {
  lat:number; lon:number;
  // Only keep an explicit label while the pin is still at the selected point.
  label?:{ name:string; address:string };
  source?:"gps"|"search";
  accuracy?:number;
};
export type HomeResult = {
  name:string; address:string; lat:number; lon:number; dong:string;
  complex:boolean; lot:string; keys:string[];
};

function normalize(input:string) {
  return input.normalize("NFKC").toLowerCase()
    .replace(/(?:^|\s)(?:경기(?:도)?\s*)?오산시(?=\s|$)/g," ")
    .replace(/^(?:경기(?:도)?)?오산시(?!티)/,"")
    .replace(/아파트|apt\b/g,"")
    .replace(/[^가-힣a-z0-9-]/g,"")
    .replace(/(?<!\d)-|-(?!\d)/g,"")
    .replaceAll("아이파크","ipark").replaceAll("이편한","e편한")
    .replaceAll("엘에이치","lh").replaceAll("에스케이","sk").replaceAll("skview","sk뷰")
    .replaceAll("에스클래스","s클래스");
}

function streetsOf(address:string) {
  const main = address.split("(")[0].trim();
  const [road, ...more] = main.split(/,\s*/);
  return [road,...more.map(n=>road.replace(/[\d-]+$/,n))];
}

export function homeIndex(apartments:readonly Apartment[], addresses:readonly AddressPoint[]=[]) {
  const roads = new Map(addresses.map(p=>[p.road,p]));
  const items:HomeResult[]=[];
  for (const {name,address,lat,lon,dong,legal,alias} of apartments) {
    if (lat==null || lon==null) continue;
    const streets=streetsOf(address);
    const lots=streets.map(k=>roads.get(k)?.lot).filter((l):l is string=>!!l);
    for (const k of streets) roads.delete(k);
    const local=legal || address.match(/\(([가-힣]+동)\)/)?.[1] || "";
    const keys=[name,alias || "",address,...streets,...lots,local,dong,local+name,
      ...streets.flatMap(road=>[road+local,local+road,dong+road])]
      .filter(Boolean).map(normalize).filter(Boolean);
    items.push({name,address,lat,lon,dong,complex:true,lot:lots.filter(l=>/\d/.test(l)).join(" · "),keys});
  }
  for (const {road,lot,dong,lat,lon} of roads.values()) {
    const local=lot.split(" ")[0];
    items.push({name:road,address:lot,lot,dong,lat,lon,complex:false,
      keys:[road,lot,dong,local,road+local,local+road,dong+road].filter(Boolean).map(normalize)});
  }
  return items;
}

const collator=new Intl.Collator("ko",{numeric:true});
export function findHomes(index:readonly HomeResult[], query:string) {
  const text=query.trim().slice(0,80);
  const full=normalize(text);
  if (!full) return [];
  const terms=text.split(/\s+/).filter(t=>!/^경기(도)?$/.test(t)).map(normalize).filter(Boolean);
  // "경기대로 10-7" and "경기대로 107" must not point to the same building.
  const matches:Array<{result:HomeResult;rank:number}>=[];
  for (const result of index) {
    const {keys,complex}=result;
    const direct=keys[0]===full;
    const exact=direct || keys.includes(full);
    const prefix=keys.some(k=>k.startsWith(full));
    const contiguous=prefix || keys.some(k=>k.includes(full));
    if (!contiguous && !(terms.length>1 && !/^(?:.*[로길동])산?\d/.test(full)
      && terms.every(t=>keys.some(k=>k.includes(t))))) continue;
    const rank=direct ? 0 : exact ? 1 : prefix ? 2 : contiguous ? 3 : 4;
    matches.push({result,rank:rank*2+Number(!complex)});
  }
  matches.sort((a,b)=>a.rank-b.rank || collator.compare(a.result.name,b.result.name));
  return matches.map(m=>m.result);
}

export function pickedHome({name,address,lat,lon}:HomeResult):HomePin {
  // Never persist the query, aliases, lot lookup table, or the permission state.
  return {lat,lon,label:{name,address},source:"search"};
}
