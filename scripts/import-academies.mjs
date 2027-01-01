// Compare the two operating districts with the full J10 before publishing.
// node --experimental-strip-types scripts/import-academies.mjs [--province] [--write]
import { readFileSync, writeFileSync } from "node:fs";
import { academyRecord } from "../src/lib/academy-records.ts";
import { academyRoad, locateAcademies, readAcademies } from "../src/lib/live/academy-directory.ts";

const output = new URL("../src/lib/live/academy-directory.json",import.meta.url);
const apartments = JSON.parse(readFileSync(new URL("../data/apt_profiles.json",import.meta.url))).complexes;
// Same street and number, verified from public REFINE_ROADNM_ADDR + WGS84
// columns on 2027-01-01. The locations describe buildings, never purchases,
// a merchant relationship, exact entrances or a student's home.
const verified = [
  { road:"고을1길 20", lon:127.054495, lat:37.1430731, source:"sports" }, // PhysicalTraining
  { road:"남부대로 486-19", lon:127.0861158, lat:37.1301803, source:"currency" }, // RegionMnyFacltStus
  { road:"현충로72번길 39", lon:127.0720575, lat:37.1596157, source:"currency" },
];
const addresses = JSON.parse(readFileSync(new URL("../src/lib/home-addresses.json", import.meta.url)));

async function provincialCoordinates(key) {
  if (!key?.trim() || /^sample/i.test(key)) throw Error("경기도 정식 키가 필요합니다.");
  const url=new URL("https://openapi.gg.go.kr/TninsttInstutM");
  url.search = new URLSearchParams({KEY:key.trim(), Type:"json",pSize:"1000",pIndex:"1",SIGUN_NM:"오산시"});
  const payload=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(15_000)})
    .then(res=>{ if(!res.ok) throw Error(); return res.json(); })
    .catch(()=>{throw Error("경기데이터드림 조회에 실패했습니다.");});
  const service=payload?.TninsttInstutM;
  const head=service?.[0]?.head;
  const rows=service?.[1]?.row;
  if (head?.[1]?.RESULT?.CODE!=="INFO-000" || !Array.isArray(rows) || !rows.length ||
    head?.[0]?.list_total_count!==rows.length || rows.some(r=>r.SIGUN_NM!=="오산시"))
    throw Error("경기데이터드림 요건 또는 페이지 분할을 확인하세요.");
  return rows.flatMap(r=>{
    const address=r.REFINE_ROADNM_ADDR;
    if (typeof address !== "string" || !/^경기(?:도)?\s+오산시\s+/.test(address)) return [];
    const road=academyRoad(address);
    if (!road || !r.REFINE_WGS84_LOGT || !r.REFINE_WGS84_LAT) return [];
    return [{ road, lat:Number(r.REFINE_WGS84_LAT), lon:Number(r.REFINE_WGS84_LOGT), source:"gg" }];
  });
}

async function collect() {
  const args=process.argv.slice(2);
  if (args.some(a=>!["--province","--write"].includes(a)) || (args.includes("--write") && !args.includes("--province")))
    throw Error("저장하기 전에 --province로 경기도 전체를 대조하세요.");
  const asOf=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul"}).format(new Date());
  const load = (all=false)=>readAcademies(process.env.NEIS_API_KEY,asOf,academyRecord,all);
  const {items,counts}=await load();
  const roads=new Set(items.map(s=>academyRoad(s.address)).filter(Boolean));
  const gg=await provincialCoordinates(process.env.GG_OPENAPI_KEY);
  const input=[...addresses.rows.map(({road,lon,lat})=>({road,lon,lat,source:"address"})),...gg]
    .filter(row=>roads.has(academyRoad(row.road)));
  const result=locateAcademies(items,input);
  const legal = new Map(addresses.rows.map(b=>[b.road,b.lot?.match(/^([가-힣]+동)\s/)?.[1]]));
  const byRoad=new Map();
  for (const row of result) {
    const road=academyRoad(row.address);
    if (!road || !row.lon || !row.lat) continue;
    const source=gg.some(g=>g.road===road && g.lon===row.lon && g.lat===row.lat) ? "gg" : "address";
    byRoad.set(road,{road,lon:row.lon,lat:row.lat,source});
  }
  for (const b of verified) {
    if (roads.has(b.road) && !byRoad.has(b.road)) byRoad.set(b.road,b);
  }
  // On large multi-building sites, even two correct coordinates can be
  // hundreds of metres apart. Display the verified complex, not a guessed unit.
  const lots=new Map();
  for (const a of apartments) {
    const road=academyRoad(a.address);
    if (!road || !roads.has(road) || a.coord_source!=="exact_road_match") continue;
    if (lots.has(road)) lots.set(road,null);
    else lots.set(road,{ road, lon:a.lon, lat:a.lat, source:"complex" });
  }
  for (const [road,lot] of lots) if (lot) byRoad.set(road,lot);
  for (const row of items) {
    const road=academyRoad(row.address);
    if (!row.dong && byRoad.has(road) && legal.get(road)) byRoad.get(road).dong=legal.get(road);
  }
  const buildings=[...byRoad.values()].sort((a,b)=>a.road.localeCompare(b.road,"ko"));
  const joined=locateAcademies(items,buildings);
  console.log({asOf,counts,local:items.length,academy:items.filter(a=>a.kind==="학원").length,
    phones:items.filter(a=>a.phone).length,fees:items.filter(a=>a.fees?.length).length,
    courses:items.reduce((sum,row)=>sum+(row.fees?.length||0),0), districts:joined.filter(a=>a.dong).length,
    buildings:buildings.length,matched:joined.filter(a=>a.lon).length, complexes:joined.filter(a=>a.site==="complex").length});
  if (args.includes("--province")) {
    const full=await load(true);
    if (JSON.stringify(full.items)!==JSON.stringify(items))
      throw Error("경기도 전체와 두 시군 조회 내용이 다릅니다. 행정구역·주소·등록 상태를 대조하세요.");
    console.log("경기도 전체와 오산 소재 등록 일치",full.counts[0],items.length);
  }
  if (args.includes("--write"))
    writeFileSync(output,JSON.stringify({asOf,items,buildings},null,2)+"\n");
}
collect().catch(e=>{
  console.error(e instanceof Error && /^[가-힣]/.test(e.message) && !e.message.includes("http") ? e.message : "학원 자료 오류");
  process.exitCode=1;
});
