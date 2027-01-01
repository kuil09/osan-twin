// node --experimental-strip-types --test scripts/check-notice-feed.test.mjs
import { registerHooks } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";

const src = new URL("../src/",import.meta.url);
const stub = code => ({url:"data:text/javascript,"+encodeURIComponent(code),shortCircuit:true});
registerHooks({
  resolve(id,c,next){
    if (!c.parentURL?.startsWith(src.href))return next(id,c);
    if(id==="next/cache")return stub("export const unstable_cache=f=>f;");
    if(id==="next/server")return stub("export const NextResponse=Response;export const after=fn=>globalThis.jobs.push(fn)");
    if(id==="@/lib/db")return stub("export function sql(...args){return globalThis.fakeNoticeSql(...args)}");
    if(!(id.startsWith("@/") || id.startsWith(".")))return next(id,c);
    const u=id.startsWith("@/")?new URL(id.slice(2),src):new URL(id,c.parentURL);
    return id.endsWith(".json")?{url:u.href,shortCircuit:true,importAttributes:{type:"json"}}:next(u.href+".ts",c);
  },
});
const {noticeKey, scheduleNotices} = await import("../src/lib/live/notice-feed.ts");
const {collectNotices,kickLocalRefresh,prepareLocalNotices,refreshedNotices,refreshHealth}=await import("../src/lib/live/local-refresh.ts");
const {mealSchools}=await import("../src/lib/school-meals.ts");
const {GET:lifeRoute}=await import("../src/app/api/life/route.ts");
const GET=()=>lifeRoute(new Request("https://example.invalid/api/life"));
const now=new Date("2026-12-31T12:00:00+09:00");
const today = "2026-12-31";
const hr=3600_000;
const {homeDistrict}=await import("../src/lib/home-candidate.ts");
const school={...mealSchools[0],lat:37.1481,lon:127.04796,dong:homeDistrict(127.04796,37.1481)};
function reply(s, date=today) {
  return { SchoolSchedule:[
    {head:[{list_total_count:1},{RESULT:{CODE:"INFO-000"}}]},
    {row:[{ATPT_OFCDC_SC_CODE:"J10",SD_SCHUL_CODE:s.code,SCHUL_NM:s.name,
      AA_YMD:date.replaceAll("-",""),EVENT_NM:"학부모 공개수업",EVENT_CNTNT:"비공개 상세 내용"}]},
  ] };
}

function configure(t, key) {
  const saved=process.env.NEIS_API_KEY;
  if (key) process.env.NEIS_API_KEY=key;
  else delete process.env.NEIS_API_KEY;
  t.after(()=>{
    if(saved===undefined) delete process.env.NEIS_API_KEY;
    else process.env.NEIS_API_KEY=saved;
  });
}

const {GET:calendarRoute}=await import("../src/app/api/calendar/route.ts");
const calendar=()=>calendarRoute(new Request("https://example.invalid/api/calendar"));
const {POST:nearby}=await import("../src/app/api/nearby/route.ts");

function coldWorker(t,read) {
  configure(t,"test-schedule");
  t.mock.timers.enable({apis:["Date","setTimeout"],now:+now});
  const env=process.env.DATABASE_URL;
  process.env.DATABASE_URL="test-only";
  const reset=()=>{
    delete globalThis.osanNextNoticeCheck;
    delete globalThis.osanLeaseMisses;
    delete globalThis.osanNoticeState;
    delete globalThis.osanNoticeRead;
  };
  reset();
  globalThis.jobs=[];
  const queries=[];
  globalThis.fakeNoticeSql=async (query,args)=>{
    queries.push([query,args]);
    if(query.includes("neis-calendar-lease-v1"))return [];
    return [{payload:JSON.stringify(await read())}];
  };
  const fetch=t.mock.method(globalThis,"fetch",async()=>{throw Error("unexpected fetch");});
  t.after(()=>{
    reset();
    delete globalThis.jobs;
    delete globalThis.fakeNoticeSql;
    if(env===undefined)delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL=env;
    assert.equal(fetch.mock.callCount(),0);
  });
  return queries;
}

const fixture=age=>{
  const refreshed_at=new Date(+now-age).toISOString();
  return {version:"neis-school-calendar-v1",refreshed_at,sources:{},turn:4,
    items:scheduleNotices(reply(school),school,refreshed_at,today,"2027-01-30",[])};
};
const runAfter=()=>Promise.all(globalThis.jobs.splice(0).map(run=>run()));
const found=events=>events.some(item=>item.id==="neis-7679076-2026-12-31");

test("첫 달력·집 주변·생활 요청은 저장 공지를 함께 읽고 기존 2시간 만료를 연장하지 않는다",async t=>{
  const saved=fixture(hr);
  const queries=coldWorker(t,()=>saved);
  // Public junction, never passed to the shared SQL read.
  const point=()=>new Request("https://example.invalid/api/nearby",{
    method:"POST",body:new URLSearchParams({lat:"37.14331667",lon:"127.07816389"}),
  });
  const responses=await Promise.all([calendar(),nearby(point()),GET()]);
  assert.equal(responses[1].headers.get("cache-control"),"no-store");
  for(const response of responses){
    const json=await response.json();
    assert.ok(found(json.local_events??json.events));
  }
  await runAfter();
  t.mock.timers.tick(hr-1);
  await prepareLocalNotices();
  await kickLocalRefresh();
  assert.deepEqual(queries,[["select payload from local_refresh where id = $1",["neis-school-calendar-v1"]]]);
  t.mock.timers.tick(1);
  await prepareLocalNotices();
  assert.equal(queries.length,1); // Warm stale response does not wait for SQL.
  await kickLocalRefresh();
  assert.equal(queries.length,3);
  assert.match(queries[2][0],/neis-calendar-lease-v1/);
});

test("느린 DB는 첫 250ms만 함께 대기하고 정적 응답 뒤 같은 읽기를 이어받는다",async t=>{
  const pending=Promise.withResolvers();
  const queries=coldWorker(t,()=>pending.promise);
  let ready=0;
  const first=prepareLocalNotices().then(()=>ready++);
  t.mock.timers.tick(249);
  const second=prepareLocalNotices().then(()=>ready++);
  await Promise.resolve();
  assert.equal(ready,0);
  t.mock.timers.tick(1);
  await Promise.all([first,second]);
  assert.equal(ready,2);
  const fallback=await (await calendar()).json();
  assert.ok(fallback.local_events.length>0 && !found(fallback.local_events));
  const after=runAfter();
  pending.resolve(fixture(hr));
  await after;
  assert.ok(found((await (await calendar()).json()).local_events));
  await runAfter();
  assert.equal(queries.length,1);
});

test("DB 장애 시 정적 응답과 5분 재시도 제한, 복구 시 48시간 미만 자료만 허용한다",async t=>{
  let saved;
  const queries=coldWorker(t,()=>{
    if(!saved)throw Error("offline");
    return saved;
  });
  const fallback=await (await GET()).json();
  assert.ok(fallback.events.length>0 && !found(fallback.events));
  await runAfter();
  saved=fixture(48*hr-300001);
  t.mock.timers.tick(299999);
  await prepareLocalNotices();
  await kickLocalRefresh();
  assert.equal(queries.length,1);
  t.mock.timers.tick(1);
  await prepareLocalNotices();
  assert.ok(found(refreshedNotices()));
  assert.equal(queries.length,2);
  await kickLocalRefresh();
  assert.match(queries[2][0],/neis-calendar-lease-v1/);
  t.mock.timers.tick(1);
  assert.deepEqual(refreshedNotices(),[]);
  t.mock.timers.tick(60000);
  await prepareLocalNotices();
  assert.deepEqual(refreshedNotices(),[]);
  await kickLocalRefresh();
  assert.equal(queries.length,4);
  assert.match(queries.at(-1)[0],/^select payload/);
  t.mock.timers.tick(299999);
  await kickLocalRefresh();
  assert.equal(queries.length,4);
  t.mock.timers.tick(1);
  await kickLocalRefresh();
  assert.equal(queries.length,6);
  assert.match(queries.at(-1)[0],/neis-calendar-lease-v1/);
  t.mock.timers.tick(15*60000-1);
  await kickLocalRefresh();
  assert.equal(queries.length,6);
  t.mock.timers.tick(1);
  saved=fixture(0);
  await kickLocalRefresh();
  assert.equal(queries.length,7);
  assert.equal(globalThis.osanLeaseMisses,undefined);
});

test("키가 없거나 샘플이면 게시판·API·DB를 조회하지 않고 저장된 자동 자료도 쓰지 않는다", async t => {
  configure(t);
  const fetch = t.mock.method(globalThis, "fetch", () => { throw Error("No network allowed"); });
  globalThis.osanNoticeState = fixture(0);
  t.after(() => { delete globalThis.osanNoticeState; });
  for (const key of ["", "sample", "sample key"]) {
    process.env.NEIS_API_KEY = key;
    await prepareLocalNotices();
    await kickLocalRefresh();
    assert.deepEqual(refreshedNotices(), []);
    assert.deepEqual(refreshHealth(), {refreshed_at:null,sources:{}});
    assert.deepEqual((await collectNotices(fixture(0),now)).items, []);
  }
  assert.equal(fetch.mock.callCount(),0);
});

test("기존 게시판 저장본과 새 캐시의 본문에 섞인 옛 글은 둘 다 무시한다", async t => {
  const old = {...fixture(hr),version:undefined,sources:{library:{titles:1}}};
  const queries = coldWorker(t, () => old);
  await prepareLocalNotices();
  assert.deepEqual(refreshedNotices(), []);
  assert.deepEqual(refreshHealth().sources,{});
  assert.equal(queries.length,1);
  await kickLocalRefresh();
  const row={...fixture(hr).items[0],id:"notice-library-909090",url:"https://www.osanlibrary.go.kr/"};
  globalThis.osanNoticeState={...fixture(hr),items:[row]};
  assert.deepEqual(refreshedNotices(),[]);
});

test("두 시간에 네 학교씩 48개교를 한 번씩 조회하며 게시판과 개인 위치에 접근하지 않는다", async t => {
  configure(t,"unit-test-secret");
  const calls = t.mock.method(globalThis,"fetch",async input=>{
    const url=new URL(input);
    const match=mealSchools.find(x=>x.code===url.searchParams.get("SD_SCHUL_CODE"));
    return Response.json(reply(match,url.searchParams.get("AA_FROM_YMD")));
  });
  let state;
  for (let i=0;i<12;i++) {
    state=await collectNotices(state,new Date(+now+i*2*hr));
    assert.equal(Object.keys(state.sources).length,4);
    assert.ok(Object.values(state.sources).every(x=>x.status==="ok" && x.titles===1));
    assert.doesNotMatch(JSON.stringify(state),/unit-test-secret|비공개 상세 내용/);
  }
  assert.equal(calls.mock.callCount(),48);
  const codes=new Set();
  for(const {arguments:[input, options]} of calls.mock.calls){
    const url=new URL(input);
    assert.equal(url.origin+url.pathname,"https://open.neis.go.kr/hub/SchoolSchedule");
    assert.equal(url.searchParams.get("KEY"),"unit-test-secret");
    assert.equal(url.searchParams.get("ATPT_OFCDC_SC_CODE"),"J10");
    assert.equal(url.searchParams.get("Type"),"json");
    assert.ok(!url.searchParams.has("lat") && !url.searchParams.has("lon"));
    assert.equal(options.redirect,"error");
    assert.equal(options.cache,"no-store");
    assert.match(url.searchParams.get("AA_TO_YMD"),/^\d{8}$/);
    codes.add(url.searchParams.get("SD_SCHUL_CODE"));
  }
  assert.deepEqual(codes,new Set(mealSchools.map(s=>s.code)));
  for(const row of state.items){
    assert.ok(row.dong);
    assert.equal(row.dong,homeDistrict(row.lon,row.lat));
    assert.equal(row.published_at,undefined);
  }
});

test("동시 방문을 합치고 DB 실행권을 받은 인스턴스만 자격 증명 없이 결과를 저장한다", async t=>{
  configure(t,"unit-test-secret");
  const old=process.env.DATABASE_URL;
  process.env.DATABASE_URL="test-only";
  const queries=[];
  globalThis.fakeNoticeSql=async (query,args)=>{
    queries.push([query,args]);
    return query.includes("neis-calendar-lease-v1") ? [{id:"neis-calendar-lease-v1"}] : [];
  };
  t.after(()=>{
    if(old===undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL=old;
    delete globalThis.fakeNoticeSql;
    delete globalThis.osanNextNoticeCheck;
    delete globalThis.osanNoticeState;
    delete globalThis.osanNoticeRead;
  });
  const fetch=t.mock.method(globalThis,"fetch",async()=>Response.json({RESULT:{CODE:"INFO-200"}}));
  await Promise.all([prepareLocalNotices(),prepareLocalNotices()]);
  assert.equal(fetch.mock.callCount(),0);
  await Promise.all([kickLocalRefresh(),kickLocalRefresh()]);
  await kickLocalRefresh();
  assert.equal(fetch.mock.callCount(),4);
  assert.equal(queries.length,3);
  assert.match(queries[1][0],/interval '2 hours'/);
  assert.equal(queries[2][1][0],"neis-school-calendar-v1");
  assert.doesNotMatch(JSON.stringify(queries),/unit-test-secret/);
});

test("직접 원문에서 학교·게시판 식별자를 구분하고 추적 파라미터는 합친다",()=>{
  const child="https://www.osanchild.or.kr/board/view.asp?BoardID=0001&sn=12005";
  assert.equal(noticeKey(child+"&page=1"),"child-center:12005");
  assert.equal(noticeKey(child.replace("0001","0008")),"");
  assert.equal(noticeKey(child+"&sn=1"),"");
  const info="https://unam-e.goehs.kr/unam-e/na/ntt/selectNttInfo.do?mi=6381&bbsId=3178&nttSn=1352493";
  assert.equal(noticeKey(info+"&page=1"),noticeKey(info));
  assert.notEqual(noticeKey(info),noticeKey(info.replaceAll("unam-e","uncheon-e")));
});
