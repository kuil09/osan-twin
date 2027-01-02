import type { RegisteredStore } from "./live/osaek-directory";
import type { ClayIcon } from "./clay-icons";

export const payCategories = [
  "마트·편의점", "식료품", "병원·약국", "음식점", "카페·간식", "학원·교육",
  "미용·건강", "생활·수리", "옷·잡화", "문화·운동", "자동차·주유", "반려동물", "기타",
] as const;
export type PayCategory=typeof payCategories[number];
export type PayFilter={ text:string; area:string; category:string; near:boolean; limit:number };
export const pageSize=24;
export const initialFilter:PayFilter={text:"",area:"",category:"",near:false,limit:pageSize};
export type PayLabel = { shop:RegisteredStore; caption:string; distance?:number };
export type PayChoice = { focus:PayLabel; day:string; labels:PayLabel[]; awaitingCheck?:boolean };

const groups:[RegExp,PayCategory][]=[
  [/동물병원|애완동물|반려동물/,"반려동물"],
  [/약국|의원|병원|의료|치과|한약방|의약품|산후조리|외과|내과|피부과|이비인후과|소아과|안과|산부인과|정신과/,"병원·약국"],
  [/편의점|슈퍼마켓|마트|종합소매점|구내매점/,"마트·편의점"],
  [/음식점|식당|치킨|[한중일]식전문|분식|고깃집|서양식|패스트푸드|주점|뷔페|출장연회/,"음식점"],
  [/커피|아이스크림|제과|제빵|카페/,"카페·간식"],
  [/정육|식음료|농산물|수산물|주류|건강보조식품|인삼/,"식료품"],
  [/학원|교육|교습|유치원|보육|문구|서적/,"학원·교육"],
  [/미용|화장품|체형|피부|이발소|안경|사우나|가발/,"미용·건강"],
  [/자동차|차량|주유|세차|주차|타이어|오토바이|연료판매/,"자동차·주유"],
  [/의류|귀금속|잡화|유아복|신발|양복|가방|교복|선물/,"옷·잡화"],
  [/취미|스포츠|골프|당구|노래방|숙박|헬스|오락|레저|자전거|악기|예술|완구|영화|비디오|호텔|여행사/,"문화·운동"],
  [/세탁|수리|수선|건축|화원|주방|가정|사진관|통신기기|침구|인쇄|컴퓨터|가구|커튼|전기|보일러|실내장식|이사|택배|방문판매|가전|장비|정수기/,"생활·수리"],
];

export function payCategory(industry:string):PayCategory {
  return groups.find(([pattern])=>pattern.test(industry))?.[1] ?? "기타";
}

export function payIcon(group:PayCategory, industry:string):ClayIcon {
  if (group==="병원·약국") return industry==="약국" ? "pharmacy" : "clinic";
  if (group==="음식점") return "restaurant";
  if (group==="카페·간식") return "cafe";
  if (group==="학원·교육") return "class";
  if (group==="식료품" || group==="마트·편의점") return "market";
  if (group==="문화·운동") return "event";
  return "shop";
}

export function industryLabel(text:string) {
  return text.replace(/^기타교육\.교습\.학원$/,"교육·교습").replace(/^입시학원,보습학원$/,"입시·보습학원")
    .replace("기술.직업훈력학원","기술·직업훈련학원").replace("오양.보육.복지시설","보육·복지시설")
    .replace("무수도장 등(학원)","무술도장 등 학원").replace("일반음식점","음식점").replace("미용실(두발전문)","미용실")
    .replace("기타식음료품","식음료품").replace("식음료(기타)","식음료품")
    .replace("슈퍼마켓.마트","슈퍼·마트").replace("피부.체형미관리","피부·체형 관리")
    .replace(/[.,]/g,"·");
}

// Match individual business types. Searching for a pharmacy should not
// return every clinic just because both share a filter.
function synonyms(industry:string) {
  if (/커피전문점/.test(industry)) return "카페";
  if (/제과|제빵/.test(industry)) return "빵집 베이커리";
  if (/미용실/.test(industry)) return "헤어";
  if (/동물병원/.test(industry)) return "동물병원";
  if (/애완동물/.test(industry)) return "반려동물 펫";
  if (/무수도장/.test(industry)) return "도장 학원";
  if (/^일반음식점$/.test(industry)) return "식당";
  if (/의원|내과|산부인과|한의원|치과|외과|안과|이비인후과|소아과|정신과|피부과/.test(industry)) return "병원";
  return "";
}

const normalize = (value:string)=>value.normalize("NFKC").toLowerCase()
  .replace(/[^가-힣0-9a-zㄱ-ㅎ-]/g,"")
  .replace(/지에스(?:이십오|이오|25)/g,"gs25").replace(/씨유|시유편의점/g,"cu")
  .replace(/세븐일레븐|7일레븐/g,"711").replace(/이마트이십사/g,"이마트24");
export function payKey(item:RegisteredStore) {
  return item.name+"\n"+item.address;
}

export function indexStores(items:RegisteredStore[], metres?:(point:{lat:number;lon:number})=>number) {
  return items.map(shop=>{
    const category=payCategory(shop.industry);
    const name=normalize(shop.name);
    const type=normalize(industryLabel(shop.industry));
    const address=normalize(shop.address);
    const legal=normalize(shop.legal);
    const district=normalize(shop.point?.dong ?? "");
    const search=[name,address,legal,district,type,normalize(shop.industry),normalize(synonyms(shop.industry)),normalize(shop.point?.complex ?? "")];
    const distance=shop.point && metres ? metres(shop.point) : undefined;
    return {shop,name,address,category,search,distance};
  });
}
export type IndexedStore=ReturnType<typeof indexStores>[number];

export function filterStores(rows:IndexedStore[], {category,area,text,near}:PayFilter) {
  const terms=text.trim().slice(0,72).split(/\s+/).filter(t=>!/^(경기|경기도|오산시)$/.test(t)).map(normalize).filter(Boolean);
  const joined=terms.join("");
  // A street number identifies a single building. Do not match 23 with
  // 230-1, or find 23 in a brand name at the other end of the same street.
  const street=terms.flatMap((term,index)=>{
    const next=terms[index+1] ?? "";
    if (/(?:로|길)$/.test(term) && /^\d+(?:-\d+)?$/.test(next)) return [term+next];
    if (/(?:로|길)\d+(?:-\d+)?$/.test(term)) return [term];
    return [];
  })[0];
  const result=[];
  if (text.trim() && !joined && !/^(경기|경기도|오산시)(\s+오산시)?$/.test(text.trim())) return [];
  for (const row of rows) {
    const {shop,name,distance}=row;
    if (street && row.address!==street) continue;
    if (near && (distance==null || distance>1000)) continue;
    if (category && category!==row.category) continue;
    if (area && !(area.startsWith("legal:") ? shop.legal===area.slice(6) : shop.point?.dong===area)) continue;
    if (terms.length && !terms.every(t=>row.search.some(key=>key.includes(t))) &&
        !row.search.some(key=>key.includes(joined))) continue;
    const rank=!joined ? 0 : name===joined ? 0 : name.startsWith(joined) ? 1 : name.includes(joined) ? 2 : 3;
    result.push({row,rank});
  }
  // The feed is already in Korean name / street order. A stable sort retains
  // this order at the same address and puts missing coordinates last.
  return result.sort((a,b)=>a.rank-b.rank || (a.row.distance ?? Infinity)-(b.row.distance ?? Infinity))
    .map(r=>r.row);
}

function onlyAddress(category:PayCategory,shop:RegisteredStore) {
  return !shop.industry || category==="음식점" || category==="카페·간식";
}

function asLabel({shop,distance,category}:IndexedStore):PayLabel {
  // Restaurant data is useful for payment lookup. Keep restaurants off the
  // general map and point only to the street when a customer selects one.
  const addressOnly=onlyAddress(category,shop);
  return { shop,distance,caption:addressOnly ? shop.address : shop.name };
}

// Keep a bounded set around the chosen address and leave the full index in
// the directory. Rows at one address can be switched in the detail itself.
export function chooseStore(selected:IndexedStore, matches:IndexedStore[], day:string,
  metres:(lat:number,lon:number,lat2:number,lon2:number)=>number):PayChoice {
  const focus=asLabel(selected);
  const point=focus.shop.point;
  const labels:PayLabel[]=point ? [focus] : [];
  if (point && focus.caption!==focus.shop.address) {
    const taken=new Set([selected.shop.address]);
    const nearby=[];
    for (const row of matches) {
      const other=row.shop.point;
      if (!other || taken.has(row.shop.address) || onlyAddress(row.category,row.shop)) continue;
      if (Math.abs(point.lat-other.lat)>.005 || Math.abs(point.lon-other.lon)>.006) continue;
      const d=metres(point.lat,point.lon,other.lat,other.lon);
      if (d>40 && d<=450) nearby.push({row,d});
    }
    for (const {row} of nearby.sort((a,b)=>a.d-b.d)) {
      if (taken.has(row.shop.address)) continue;
      taken.add(row.shop.address);
      labels.push(asLabel(row));
      if (labels.length===9) break;
    }
  }
  return {focus,labels,day};
}
