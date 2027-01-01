// node --experimental-strip-types --test scripts/check-provider-request.test.mjs
import {registerHooks} from "node:module";
import assert from "node:assert/strict";
import {test} from "node:test";
const src=new URL("../src/",import.meta.url);
const stub=code=>({url:"data:text/javascript,"+encodeURIComponent(code),shortCircuit:true});
registerHooks({resolve(id,context,next){
  if (!context.parentURL?.startsWith(src.href))return next(id,context);
  if (id==="next/cache")return stub("export const unstable_cache=f=>f;");
  if (id==="next/server")return stub("export const NextResponse=Response; export const after=f=>globalThis.afterJobs.push(f);");
  if (id==="@/lib/db")return stub("export const sql=(...args)=>globalThis.querySpy(...args);");
  if (id==="server-only")return stub("export {};");
  if (!id.startsWith("@/") && !id.startsWith("."))return next(id,context);
  const url=id.startsWith("@/")?new URL(id.slice(2),src):new URL(id,context.parentURL);
  if(id.endsWith(".json"))return {url:url.href,importAttributes:{type:"json"},shortCircuit:true};
  return next(url.href+".ts",context);
}});
const {providerJson,blockedUntil,ProviderFailure}=await import("../src/lib/live/provider-request.ts");
const {mealSchools}=await import("../src/lib/school-meals.ts");
const actions=await Promise.all(["school-meals","school-calendar","school-classes","academies","jobs",
  "osaek-pay","benefits","calendar","life","nearby"].map(route=>import("../src/app/api/"+route+"/route.ts")));
const [meals,schedule,classes,academies,jobs,pay,benefits,calendar,life,nearby]=actions;
const req=query=>new Request("https://example.invalid/"+(query ? "?"+query : ""));
const api=(r,q)=>r.GET(req(q));
const code=i=>"school="+mealSchools[i].code;
const later=()=>new Promise(resolve=>setImmediate(resolve));
const day=Date.parse("2027-01-02T12:00:00+09:00");
const ok=()=>Response.json({RESULT:{CODE:"INFO-200"}});
const fail=(status=429, delay="3600")=>new Response("upstream fixture-private",{
  status,headers:delay ? {"Retry-After":delay} : {},
});
const send=(service="SchoolSchedule",init={})=>providerJson("neis",service,"https://fixture.invalid",init);
function setup(t,fn){
  const env=process.env;
  process.env={NEIS_API_KEY:"fixture-private",GG_OPENAPI_KEY:"fixture-private",ODCLOUD_SERVICE_KEY:"fixture-private"};
  t.mock.timers.enable({apis:["Date"],now:day});
  globalThis.afterJobs=[];
  t.after(()=>{
    process.env=env;
    delete globalThis.osanOriginLanes;
    delete globalThis.afterJobs;
    delete globalThis.querySpy;
    delete globalThis.osanNextNoticeCheck;
    delete globalThis.osanNoticeState;
  });
  return t.mock.method(globalThis,"fetch",fn);
}

test("48개 학교 동시 조회가 429를 만나면 대기 중인 급식과 다른 나이스 서비스의 발송도 멈춘다",async t=>{
  const calls=setup(t,async()=>{await later();return fail();});
  const results=await Promise.all(mealSchools.map((_,i)=>api(meals,code(i))));
  assert.equal(calls.mock.callCount(),4);
  for(const r of [...results,await api(schedule,code(0)),await api(classes,code(0)+"&week=0")]){
    assert.equal(r.status,503);
    assert.equal(r.headers.get("retry-after"),"3600");
    assert.equal(r.headers.get("cache-control"),"no-store");
    assert.doesNotMatch(await r.text(),/fixture-private|KEY=|open\.neis/);
  }
  t.mock.timers.tick(300000);
  assert.equal((await api(meals,code(1))).headers.get("retry-after"),"3300");
  const statements=[];
  process.env.DATABASE_URL="in-memory-spy";
  globalThis.querySpy=async q=>{statements.push(q);return [];};
  await api(calendar);
  await Promise.all(globalThis.afterJobs.map(f=>f()));
  assert.equal(statements.length,1);
  assert.match(statements[0],/^select payload/);
  assert.equal(calls.mock.callCount(),4);
});

test("긴 HTTP 날짜는 짧은 후발 응답으로 줄지 않고 복구 시도는 하나만 보낸다",async t=>{
  const calls=setup(t,async()=>ok());
  let finish;
  calls.mock.mockImplementationOnce(async()=>fail(429,new Date(day+120_000).toUTCString()));
  calls.mock.mockImplementationOnce(async()=>fail(429,"30"),1);
  const pair=await Promise.allSettled([send(),send("classInfo")]);
  assert.ok(pair.every(r=>r.status==="rejected" && r.reason.reason==="quota"));
  assert.equal(blockedUntil("neis"),day+120_000);
  t.mock.timers.tick(119999);
  await assert.rejects(send(),ProviderFailure);
  t.mock.timers.tick(1);
  calls.mock.mockImplementationOnce(()=>new Promise(r=>{finish=r;}),2);
  const wave=Promise.allSettled(Array.from({length:20},()=>send()));
  await later();
  assert.equal(calls.mock.callCount(),3);
  finish(fail(429,"not-a-date"));
  assert.ok((await wave).every(r=>r.status==="rejected"));
  assert.equal(calls.mock.callCount(),3);
  assert.equal(blockedUntil("neis"),day+180_000);
  t.mock.timers.tick(60_000);
  await send();
  assert.equal(blockedUntil("neis"),0);
});

test("서비스 장애는 다른 업무를 막지 않고 정상 복구 뒤 대기 시간이 초기화된다",async t=>{
  let phase="retry";
  const calls=setup(t,async()=>phase==="retry" ? fail(503,"75") : phase==="down" ? fail(500,"") : ok());
  await assert.rejects(send());
  phase="ok";
  assert.deepEqual(await send("mealServiceDietInfo"),{RESULT:{CODE:"INFO-200"}});
  t.mock.timers.tick(74999);
  await assert.rejects(send());
  assert.equal(calls.mock.callCount(),2);
  t.mock.timers.tick(1);
  await send();
  phase="down";
  await assert.rejects(send());
  assert.equal(blockedUntil("neis","SchoolSchedule")-Date.now(),10_000);
  t.mock.timers.tick(10_000);
  await assert.rejects(send());
  assert.equal(blockedUntil("neis","SchoolSchedule")-Date.now(),20_000);
});

test("본문에 포함된 인증 오류, 시간표 데이터의 인증 거절과 정상 무자료를 구분한다",async t=>{
  const calls=setup(t,async()=>Response.json({classInfo:[{head:[{}, {RESULT:{CODE:"ERROR-290"}}]}]}));
  await assert.rejects(send("classInfo"),e=>e.reason==="denied");
  await assert.rejects(send(),e=>e.reason==="denied");
  assert.equal(calls.mock.callCount(),1);
  t.mock.timers.tick(900_000);
  calls.mock.mockImplementation(async()=>ok());
  assert.deepEqual(await send(),{RESULT:{CODE:"INFO-200"}});
});

test("잡아바 429는 오색전 원본도 막고 검토한 가맹점 명부는 보존한다",async t=>{
  const calls=setup(t,async()=>fail());
  t.mock.method(console,"warn",()=>{});
  assert.equal((await (await api(jobs)).json()).partial,true);
  assert.equal(calls.mock.callCount(),2);
  const fallback=await (await api(pay)).json();
  assert.equal(fallback.archived,true);
  assert.ok(fallback.items.length>100);
  t.mock.timers.tick(301_000);
  await api(jobs);
  await api(pay);
  assert.equal(calls.mock.callCount(),2);
  assert.equal(blockedUntil("gg"),day+3600_000);
});

test("정부24는 인증 거절 뒤 나머지 ID를 발송하지 않고 검토 안내를 남긴다",async t=>{
  const calls=setup(t,async()=>fail(401,""));
  const read=async()=>await (await api(benefits)).json();
  assert.deepEqual(await read(),{items:[],checkedAt:null,partial:true});
  assert.equal(calls.mock.callCount(),3);
  t.mock.timers.tick(300_000);
  assert.equal((await read()).partial,true);
  assert.equal(calls.mock.callCount(),3);
  assert.equal(blockedUntil("gov24"),day+900_000);
});

test("학원 원본 한 쪽이 거절되면 다른 관할의 진행 중 요청을 중단하고 검토본을 제공한다",async t=>{
  let stopped=false;
  const calls=setup(t,async (url,{signal})=>{
    if(url.searchParams.get("ADMST_ZONE_NM")==="오산시"){
      await later();
      return fail(403,"");
    }
    return new Promise((_,reject)=>signal.addEventListener("abort",()=>{
      stopped=true;
      reject(signal.reason);
    },{once:true}));
  });
  const response=await api(academies);
  assert.equal((await response.json()).stale,true);
  assert.equal(calls.mock.callCount(),2);
  assert.equal(stopped,true);
  assert.equal(blockedUntil("neis"),day+900_000);
});

test("허용하지 않은 쿼리는 공지 갱신 등록과 원본 조회 전에 거부한다",async t=>{
  const calls=setup(t,async()=>ok());
  for(const r of [jobs,pay,academies,benefits,calendar,life,nearby])assert.equal((await api(r,"x=1")).status,400);
  for(const path of ["","?extra=1"]){
    const request=new Request("https://example.invalid/api/nearby"+path,{
      method:"POST",body:new URLSearchParams({lat:"37.14331667",lon:"127.07816389",...(!path?{x:"1"}:{})})});
    assert.equal((await nearby.POST(request)).status,400);
  }
  assert.deepEqual(globalThis.afterJobs,[]);
  assert.equal(calls.mock.callCount(),0);
});

test("빈 키와 샘플·자리표시자로는 자격 증명 없는 API 화면에서 원본을 사용하지 않는다",async t=>{
  const calls=setup(t,async()=>ok());
  for (const value of [" ","sample_key"," sample ","null","undefined","test"]){
    for(const name of ["NEIS_API_KEY","GG_OPENAPI_KEY","ODCLOUD_SERVICE_KEY"])process.env[name]=value;
    assert.equal((await (await api(meals,code(0))).json()).source,"school-link");
    assert.equal((await (await api(schedule,code(0))).json()).source,"school-link");
    assert.equal((await (await api(classes,code(0)+"&week=0")).json()).source,"school-link");
    assert.equal((await (await api(academies)).json()).stale,true);
    assert.equal((await (await api(pay)).json()).archived,true);
    assert.equal((await (await api(benefits)).json()).partial,true);
    assert.equal((await (await api(jobs)).json()).jobaba.mode,"export");
  }
  assert.equal(calls.mock.callCount(),0);
});

test("대기 중 취소된 조회는 슬롯을 점유하거나 재개 후 전송하지 않는다",async t=>{
  let release;
  const pending=new Promise(resolve=>{release=resolve;});
  const calls=setup(t,async()=>{await pending;return ok();});
  const wave=Promise.all(Array.from({length:4},()=>send()));
  const controller=new AbortController();
  const queued=send("classInfo",{signal:controller.signal});
  controller.abort();
  await assert.rejects(queued,ProviderFailure);
  release();
  await wave;
  assert.equal(calls.mock.callCount(),4);
  assert.equal(blockedUntil("neis","classInfo"),0);
});

test("당일 검토된 오색전 명부는 호출하지 않고 다음 날 느린 갱신은 응답 이후 마친다",async t=>{
  const result=Promise.withResolvers();
  const calls=setup(t,()=>result.promise);
  const {default:reviewed}=await import("../src/lib/live/osaek-reviewed.json",{with:{type:"json"}});
  t.mock.timers.setTime(Date.parse(reviewed.asOf+"T12:00:00+09:00"));
  const first=await api(pay);
  const data=await first.json();
  assert.equal(data.archived,true);
  assert.equal(data.stale,false);
  assert.equal(data.items.length,reviewed.items.length);
  assert.equal(calls.mock.callCount(),0);
  assert.match(first.headers.get("CDN-Cache-Control"),/s-maxage=21600/);
  t.mock.timers.tick(86_400_000);
  const laterResult=await api(pay);
  const laterData=await laterResult.json();
  assert.equal(laterData.stale,true);
  assert.equal(laterData.asOf,reviewed.asOf);
  assert.equal(calls.mock.callCount(),1);
  assert.equal(globalThis.afterJobs.length,1);
  result.resolve(fail(429,"600"));
  await globalThis.afterJobs[0]();
  assert.equal(calls.mock.callCount(),1);
});

test("느린 잡아바 조회가 편집 공고를 막지 않으며 같은 시각의 응답은 발송 작업을 공유한다",async t=>{
  const result=Promise.withResolvers();
  const calls=setup(t,()=>result.promise);
  t.mock.timers.tick(2*86_400_000);
  const responses=await Promise.all([api(jobs),api(jobs)]);
  for (const response of responses) {
    const body=await response.json();
    assert.equal(body.partial,true);
    assert.equal(body.checkedAt,null);
    assert.ok(body.items.length>0);
    assert.equal(body.jobaba.mode,"export");
  }
  assert.equal(calls.mock.callCount(),2);
  result.resolve(fail(429,"600"));
  await Promise.all(globalThis.afterJobs.map(f=>f()));
  assert.equal(calls.mock.callCount(),2);
});
