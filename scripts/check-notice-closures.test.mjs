// node --experimental-strip-types --test scripts/check-notice-closures.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const src=new URL("../src/",import.meta.url);
const stub=code=>({url:"data:text/javascript,"+encodeURIComponent(code),shortCircuit:true});
registerHooks({
  resolve(id,ctx,next){
    if(!ctx.parentURL?.startsWith(src.href))return next(id,ctx);
    if(id==="next/cache")return stub("export const unstable_cache=f=>f");
    if(id==="@/lib/db")return stub("export const sql=()=>{throw Error('unexpected SQL')}");
    if(!(id.startsWith("@/") || id.startsWith(".")))return next(id,ctx);
    const url=id.startsWith("@/")?new URL(id.slice(2),src):new URL(id,ctx.parentURL);
    return id.endsWith(".json")?{url:url.href,shortCircuit:true,importAttributes:{type:"json"}}:next(url.href+".ts",ctx);
  },
});
const {collectNotices}=await import("../src/lib/live/local-refresh.ts");
const {currentNotices,manualNotices,scheduleNotices}=await import("../src/lib/live/notice-feed.ts");
const {loadNeighborhood}=await import("../src/lib/local-data.ts");
const {mealSchools}=await import("../src/lib/school-meals.ts");
const {homeDistrict}=await import("../src/lib/home-candidate.ts");
const {civicPlaces}=await import("../src/lib/map/civic-places.ts");
const {isApplication}=await import("../src/lib/life-timing.ts");

const now=new Date("2027-01-01T14:00:00+09:00");
const school={...mealSchools[0],lon:127.04796,lat:37.1481,dong:homeDistrict(127.04796,37.1481)};
function row(s,title,date="20270107"){
  return { ATPT_OFCDC_SC_CODE:"J10",SD_SCHUL_CODE:s.code,SCHUL_NM:s.name,
    AA_YMD:date, EVENT_NM:title, EVENT_CNTNT:"본문·담당자·연락처", LOAD_DTM:"20261224" };
}
function payload(rows){
  return {SchoolSchedule:[
    {head:[{list_total_count:rows.length},{RESULT:{CODE:"INFO-000"}}]},
    {row:rows},
  ]};
}
const notices=(rows,reviewed=[])=>scheduleNotices(payload(rows),school,now.toISOString(),"2027-01-01","2027-01-31",reviewed);

test("여러 행사·학년을 학교와 날짜별로 묶고 기록 수정일을 게시일로 옮기지 않는다",async()=>{
  const event=row(school,"공개수업");
  const items=notices([
    {...event,ONE_GRADE_EVENT_YN:"Y"}, {...event,TW_GRADE_EVENT_YN:"Y"},
    {...event,TW_GRADE_EVENT_YN:"Y"}, row(school,"학부모 총회"), row(school,"작품 발표회","20270111"),
  ]);
  assert.equal(items.length,2);
  assert.equal(items[0].title,"가수초등학교 공개수업 · 학부모 총회");
  assert.equal(items[0].summary,"공개수업 · 1·2학년");
  assert.equal(items[0].published_at,undefined);
  assert.equal(items[0].checked_at,now.toISOString());
  assert.doesNotMatch(JSON.stringify(items),/본문|담당자|연락처|20261224/);
  assert.ok(!isApplication(items[0],now));
  assert.deepEqual(currentNotices([...items,...items],"2027-01-07"),items);
  assert.deepEqual(currentNotices(items,"2027-01-08"),[items[1]]);
  assert.deepEqual(currentNotices(items,"2027-01-12"),[]);
  const local=await loadNeighborhood("2027-01-07",items);
  const visible=local.events.find(x=>x.id===items[0].id);
  assert.equal(visible.url,"https://gasu-e.goehs.kr/gasu-e/main.do");
  assert.doesNotMatch(JSON.stringify(visible),/open\.neis\.go\.kr|KEY=/);
});

test("다른 학교나 날짜, 부분 응답을 정상적인 일정 삭제와 구별한다",()=>{
  const event=row(school,"졸업식");
  for (const altered of [{AA_YMD:"20270132"},{AA_YMD:"20261231"},{AA_YMD:"20270201"},{ATPT_OFCDC_SC_CODE:"B10"},
    {SD_SCHUL_CODE:"1111111"},{SCHUL_NM:"동명학교"}]) {
    assert.throws(()=>notices([{...event,...altered}]));
  }
  const partial=payload([event]);
  partial.SchoolSchedule[0].head[0].list_total_count=2;
  const load=data=>scheduleNotices(data,school,now.toISOString(),"2027-01-01","2027-01-31",[]);
  assert.throws(()=>load(partial));
  assert.throws(()=>load({RESULT:{CODE:"ERROR-300"}}));
  assert.deepEqual(load({RESULT:{CODE:"INFO-200"}}),[]);
});

test("방학의 반복 표기, 취소, 개인정보 및 기존 검증 일정은 추가하지 않는다",()=>{
  const skipped=["신정","공휴일","토요휴업일","겨울방학", "명단 발표", "개 인 정 보", "교​직원 010 1234 5678",
    "입학식 [취소]", "비공개 안내", "학부모 대표 user@host.test", "확정자 이○○", "운동회 연기"];
  const already=[{category:"학교 학사일정 (NEIS)",place:"가수초등학교 (학교 주소)",
    title:"가수초등학교 졸업식 · 종업식",start:"2027-01-07",end:"2027-01-07"}];
  const items=notices([...skipped,"졸업식","종업식","겨울방학식"].map(title=>row(school,title)),already);
  assert.equal(items.length,1);
  assert.equal(items[0].title,"가수초등학교 겨울방학식");
  const original=manualNotices[0];
  const automatic={...original,id:"notice-school-old",title:"[접수 마감] "+original.title};
  assert.deepEqual(currentNotices([automatic],"2027-01-07"),[]);
  assert.deepEqual(currentNotices([automatic,original],"2027-01-07"),[original]);
});

test("완전한 API 결과로 해당 학교만 교체하며 오류 때는 유효한 직전 일정만 유지한다", async t=>{
  const key=process.env.NEIS_API_KEY;
  process.env.NEIS_API_KEY="unit-test";
  t.after(()=>{if(key===undefined)delete process.env.NEIS_API_KEY;else process.env.NEIS_API_KEY=key;});
  t.mock.timers.enable({apis:["Date"],now:+now});
  let phase="fresh",withdrawn;
  t.mock.method(globalThis,"fetch",async input=>{
    const s=mealSchools.find(x=>x.code===input.searchParams.get("SD_SCHUL_CODE"));
    if(phase==="denied")return new Response(null,{status:403});
    if(phase==="restricted")return Response.json({RESULT:{CODE:"INFO-300"}});
    if(phase==="offline")throw Error("offline");
    if(phase==="fresh" && !withdrawn)withdrawn=s;
    if(phase==="empty" && s.code===withdrawn.code)return Response.json({RESULT:{CODE:"INFO-200"}});
    return Response.json(payload([row(s,"공개수업")]));
  });
  const seed={version:"neis-school-calendar-v1",turn:11,items:[],sources:{},refreshed_at:now.toISOString()};
  const fresh=await collectNotices(seed,now);
  assert.equal(fresh.items.length,4);
  for(const item of fresh.items){
    // The two schools at 청학로 43 share a map building, but are separate
    // API schools. Use the exact same membership rule as the map registry.
    const point=civicPlaces.find(([kind,name])=>kind==="school"&&name.split(" · ").includes(item.place));
    assert.ok(point,item.place);
    assert.deepEqual([item.lon,item.lat],point.slice(3,5));
    assert.equal(item.dong,homeDistrict(item.lon,item.lat));
  }
  const previous={...fresh,turn:11};
  phase="offline";
  const retained=await collectNotices(previous,new Date(+now+3600000));
  assert.deepEqual(retained.items,fresh.items);
  t.mock.timers.tick(10_000);
  phase="empty";
  const cleared=await collectNotices(previous,new Date(+now+3600000));
  assert.equal(cleared.items.length,3);
  assert.ok(fresh.items.some(item=>item.place===withdrawn.name));
  assert.equal(cleared.items.find(item=>item.place===withdrawn.name),undefined);
  for(phase of ["denied","restricted"]){
    t.mock.timers.tick(15*60_000);
    const blocked=await collectNotices(previous,new Date(+now+3600000));
    assert.deepEqual(blocked.items,[]);
    assert.ok(Object.values(blocked.sources).every(x=>x.status==="denied"));
  }
});
