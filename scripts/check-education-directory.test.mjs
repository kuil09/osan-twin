import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { localSchools, roomGroups } from "./import-school-directory.mjs";
import { mealSchools } from "../src/lib/school-meals.ts";
import { academyRecord } from "../src/lib/academy-records.ts";
import { academyRoad, locateAcademies, readAcademies } from "../src/lib/live/academy-directory.ts";
import directory from "../src/lib/school-directory.json" with {type:"json"};
import academy from "../src/lib/live/academy-directory.json" with {type:"json"};

registerHooks({resolve(id,ctx,next) {
  if (id.startsWith("@/lib/")) {
    const path=new URL("../src/"+id.slice(2)+(id.endsWith(".json")?"":".ts"),import.meta.url);
    if (id.endsWith(".json")) return { url:path.href, importAttributes:{type:"json"}, shortCircuit:true };
    return next(path.href,ctx);
  }
  if (id.endsWith(".json")) return { ...next(id,ctx), importAttributes: {type:"json"} };
  return next(id,ctx);
}});
const {GET} = await import("../src/app/api/academies/route.ts");
const {seoulDay}=await import("../src/lib/service-day.ts");

test("나이스 코드별 학교는 지도·급식과 일대일로 연결하고 계열과 강의실을 구분한다",()=>{
  assert.deepEqual(directory.schools.map(({code,name})=>[code,name]),mealSchools.map(s=>[s.code,s.name]));
  for (const s of directory.schools) {
    assert.match(s.phone,/^031-\d{3,4}-\d{4}$/);
    assert.ok(s.loaded<=directory.asOf);
    assert.ok(s.founded<=directory.asOf);
    if (s.kind==="고등학교") assert.ok(s.tracks.length);
    for (const row of s.rooms ?? []) {
      assert.ok([1,2].includes(row.sem));
      assert.ok(row.rooms.length);
      assert.equal(new Set(row.rooms).size,row.rooms.length);
    }
  }
  const school=mealSchools.find(s=>s.name==="오산고등학교");
  const row={ATPT_OFCDC_SC_CODE:"J10", SD_SCHUL_CODE:school.code,SCHUL_NM:school.name,
    ORG_RDNMA:"경기도 오산시 청학로 43",HMPG_ADRES:new URL(school.url).hostname, ORG_TELNO:"010-0000-0000",
    SCHUL_KND_SC_NM:"고등학교",FOND_SC_NM:"사립"};
  const profile=localSchools([row],[school])[0];
  assert.equal(profile.phone,undefined);
  assert.throws(()=>localSchools([row,row],[school]),/중복/);
  assert.throws(()=>localSchools([{...row,ORG_RDNMA:"경기도 오산시 청학로 44"}],[school]),/주소/);
  assert.throws(()=>localSchools([{...row,HMPG_ADRES:"https://example.com"}],[school]),/도메인/);
  assert.throws(()=>localSchools([], [school]),/누락/);
  const first={AY:"2026",SEM:"1",GRADE:"2",CLRM_NM:"4",SCHUL_CRSE_SC_NM:"중학교"};
  const rooms=roomGroups([first,first,{...first,SEM:"2"},{...first,SCHUL_CRSE_SC_NM:"초등학교"}],2026);
  assert.equal(rooms.length,3);
  assert.throws(()=>roomGroups([first],2027),/학년도/);
});

test("나이스 학교·학원 출처는 등록부·출처 화면과 함께 관리한다",()=>{
  const catalog=JSON.parse(readFileSync(new URL("../docs/source-catalog.json",import.meta.url)));
  const page=readFileSync(new URL("../src/app/sources/page.tsx",import.meta.url),"utf8");
  const links=catalog.filter(c=>c.id==="school"||c.id==="academies").flatMap(c=>c.sources);
  assert.equal(new Set(links.filter(s=>s.startsWith("https://open.neis.go.kr/"))).size,12);
  for (const s of links) assert.ok(page.includes(s),s);
});

test("교습비·연락처·주소와 저장한 길찾기 대표점을 대조한다",()=>{
  assert.equal(academy.items.length,new Set(academy.items.map(i=>i.id)).size);
  assert.equal(academy.buildings.length,new Set(academy.buildings.map(i=>i.road)).size);
  const joined=locateAcademies(academy.items,academy.buildings);
  assert.ok(joined.some(item=>item.site==="complex"));
  for (const item of joined) {
    assert.ok(academyRoad(item.address));
    assert.match(item.address,/^경기도 오산시 /);
    if (/아파트|빌라|연립|공동주택|\d+\s*동/.test(item.address) && !/상가|프라자|플라자|빌딩|근린생활시설/.test(item.address))
      assert.doesNotMatch(item.address,/\d+\s*호/);
    if(item.phone)assert.match(item.phone,/^(031|070)-\d{3,4}-\d{4}$/);
    assert.ok(item.loaded <= academy.asOf);
    assert.ok(item.dong?.endsWith("동"));
    if (item.lon != null) assert.ok(item.lat>=37.1 && item.lat<=37.23 && item.lon>=127 && item.lon<=127.13);
    for(const fee of item.fees ?? []) assert.ok(fee.name && fee.won>0);
  }
  assert.doesNotMatch(JSON.stringify(academy),/FA_TELNO|REPRSNTV|FRCS_NO|BIZREGNO|010[- ]\d{3,4}[- ]\d{4}/);
  assert.equal(academyRoad("경기도 오산시 청학로 12-2 3층"),"청학로 12-2");
  const site={road:"청학로 12",lon:127.07,lat:37.14,source:"address"};
  const one={address:"경기도 오산시 청학로 12 2층"};
  assert.equal(locateAcademies([one],[site,{...site,lat:37.16}])[0].lat,undefined);
  assert.equal(locateAcademies([one],[{...site,road:"청학로 12-1"}])[0].lat,undefined);
  assert.equal(locateAcademies([one],[{...site,lat:0}])[0].lat,undefined);
});

const day="2027-01-01";
const raw=(suburb,kind,id)=>({ATPT_OFCDC_SC_CODE:"J10",ADMST_ZONE_NM:suburb,ACA_ASNUM:id,
  ACA_INSTI_SC_NM:kind,ACA_NM:"예제"+kind,REG_STTUS_NM:"개원",FA_RDNMA:"경기도 오산시 청학로 1",
  FA_RDNDA:", 1층 (청학동)", FA_TELNO:"010-7777-3333",REPRSNTV_NM:"개인값"});
const example=(rows,n=rows.length)=>Response.json({acaInsTiInfo:[
  { head:[{list_total_count:n},{RESULT:{CODE:"INFO-000"}}] }, { row:rows }
]});
const city=raw("오산시","학원","1000");
const adjacent=raw("화성시","교습소","1234");

test("다른 행정구역으로 분류된 오산시 주소를 포함하고 부분·혼합·재생된 페이지는 거부한다",async()=>{
  const read=f=>readAcademies("fixture",day,academyRecord,false,async (url,options)=>{
    assert.equal(url.origin,"https://open.neis.go.kr");
    assert.equal(url.pathname,"/hub/acaInsTiInfo");
    assert.equal(options.redirect,"error");
    return f(url.searchParams.get("ADMST_ZONE_NM"),url.searchParams.get("pIndex"));
  });
  const result=await read(area=>area==="오산시" ? example([city,{...city,ACA_ASNUM:"1001",FA_RDNMA:"경기도 화성시 청학로 1"}]) : example([adjacent]));
  assert.deepEqual(result.items.map(a=>a.kind).sort(),["교습소","학원"]);
  assert.doesNotMatch(JSON.stringify(result),/010-7777-3333|개인값|fixture/);
  await assert.rejects(read(()=>example([city],2)));
  await assert.rejects(read(()=>example([city,city])));
  await assert.rejects(read(()=>example([adjacent])));
  await assert.rejects(read(()=>Response.json({RESULT:{CODE:"INFO-200"}})));
  await assert.rejects(read(()=>example([{...city,ATPT_OFCDC_SC_CODE:"B10"}])));
  await assert.rejects(read((area,p)=>area==="오산시"?example([city]):example(p==="1"?
    Array.from({length:1000},(_,i)=>({...adjacent,ACA_ASNUM:String(i+8000)})):[{...adjacent,ACA_ASNUM:"8000"}],1001)),/등록번호/);
});

test("학원 명부 요청은 기기·동네 조건을 전달하지 않고 정식 키 없이 표본을 요청하지 않는다",async t=>{
  const saved=process.env.NEIS_API_KEY;
  const original=global.fetch;
  const now=Date.parse(academy.asOf+"T12:00:00+09:00");
  const savedDate=Date;
  t.after(()=>{
    global.fetch=original;
    global.Date=savedDate;
    if (saved===undefined) delete process.env.NEIS_API_KEY;
    else process.env.NEIS_API_KEY=saved;
  });
  let when=now;
  global.Date=class extends savedDate {
    constructor(...args) {super(...(args.length?args:[when]));}
    static now(){return when;}
  };
  let requests=0;
  global.fetch=async()=>{requests++;throw Error("fixture-key")};
  const fetchRoute=(query="")=>GET(new Request("https://example.com/api/academies"+query));
  process.env.NEIS_API_KEY="sample_key";
  assert.equal((await fetchRoute("?dong=x")).status,400);
  const old=await fetchRoute();
  assert.equal(old.status,200);
  assert.equal((await old.json()).stale,true);
  assert.equal(requests,0);
  when=now+12*3600_000-5_000;
  assert.match((await fetchRoute()).headers.get("Cache-Control"),/s-maxage=5,/);
  when=now;
  process.env.NEIS_API_KEY="fixture-key";
  const [a,b]=await Promise.all([fetchRoute(),fetchRoute()]);
  assert.equal(requests,2);
  assert.equal((await a.json()).stale,true);
  assert.doesNotMatch(await b.text(),/fixture-key/);
  when=now+16*86400000;
  assert.equal((await (await fetchRoute()).json()).items.some(row=>row.fees),false);
  when=now+90*86400000+12*3600_000-1_000;
  global.fetch=async()=>{when+=2_000;throw Error("fixture")};
  assert.equal((await fetchRoute()).status,503);
  when=now+92*86400000;
  assert.equal((await fetchRoute()).status,503);
  assert.equal(seoulDay(new Date(now)).date,academy.asOf);
});
