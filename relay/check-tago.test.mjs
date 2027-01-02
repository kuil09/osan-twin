import { relayToken, authorized } from "./test-auth.mjs";
import assert from "node:assert/strict";
import test from "node:test";
import {registerHooks} from "node:module";

registerHooks({resolve(name,context,next){
  return context.parentURL?.includes("/relay/src/") && name.startsWith("./") && !name.endsWith(".ts")
    ? next(name+".ts", context) : next(name, context);
}});
const {TagoCache, default:worker} = await import("./src/index.ts");
const {TAGO_ROUTE_CITY}=await import("./src/tago-routes.ts");
const ids=[...TAGO_ROUTE_CITY.keys()];
const ok=()=>Response.json({response:{header:{resultCode:"00"},body:{items:{item:[{nodeord:3}]}}}});
const minute=60_000;
const noon=Date.parse("2027-01-02T12:00:00+09:00");

function fixture(t, respond, now=noon) {
  const db=new Map(), logs=[], writes=[];
  t.mock.method(Date,"now",()=>now);
  t.mock.method(console,"error",(...args)=>logs.push(args));
  const store={
    get:async k=>structuredClone(db.get(k)),
    put:async(k,v)=>{writes.push(k); db.set(k,structuredClone(v))},
  };
  const env={OSAN_RELAY_TOKEN:relayToken,DATA_GO_KR_KEY:"only-for-tests",RATE_LIMITER:{limit:async()=>({success:true})}};
  const restore=()=>new TagoCache({storage:store},env);
  let obj=restore();
  env.TAGO_CACHE={idFromName:id=>id,get:id=>{
    assert.equal(id,"tago");
    return {fetch:url=>obj.fetch(new Request(url))};
  }};
  const upstream=t.mock.method(globalThis,"fetch",(address,opts)=>{
    const u=new URL(address);
    assert.equal(u.origin,"https://apis.data.go.kr");
    assert.equal(opts.redirect,"manual");
    return respond(u);
  });
  const call=(service,keys)=>obj.fetch(new Request("https://tago.invalid/?service="+service+"&ids="+encodeURIComponent(keys.join(","))));
  const read=async (keys,service="location")=>(await call(service,keys)).json();
  return {db,writes,upstream,logs,read,call,restore:()=>obj=restore(),tick:ms=>now+=ms,
    publicRead:path=>worker.fetch(authorized("https://worker.invalid"+path),env,{})};
}

for(const status of [429,401,403]){
  test("TAGO HTTP "+status+"는 하나의 요청으로 묶음 전체를 차단하고 전날의 Retry-After도 지킨다", async t=>{
    let limited=true;
    const start=Date.parse("2027-01-02T23:59:00+09:00");
    const f=fixture(t,u=>limited && u.pathname.includes("BusLcInfo")
      ? new Response("provider secret",{status,headers:{"Retry-After":"3600"}}):ok(),start);
    const a=await f.read(ids.slice(0,10));
    assert.equal(f.upstream.mock.callCount(),1);
    assert.equal(a.upstreamCalls,1);
    assert.ok(a.results.every(x=>x.status===503 && x.reason==="quota-backoff"));
    assert.equal((await f.read(["1:500"],"routes")).upstreamCalls,1);
    f.restore();
    f.tick(3599999);
    assert.equal((await f.read([ids[11]])).upstreamCalls,0);
    limited=false;
    f.tick(1);
    assert.equal((await f.read([ids[11]])).budgetUsed,1);
    assert.equal(f.upstream.mock.callCount(),3);
    assert.doesNotMatch(JSON.stringify([a,[...f.db],f.logs]),/provider secret|only-for-tests/);
  });
}

test("TAGO 제한된 노선 목록의 서로 다른 페이지가 저장소를 늘리지 않는다",async t=>{
  const f=fixture(t,ok);
  const state={budget:{day:"2027-01-02",calls:40,blockedUntil:0},keys:{}};
  f.db.set("svc:routes",state);
  for(let i=1;i<=64;i++){
    const result=await f.read([i+":500"],"routes");
    assert.equal(result.results[0].reason,"daily-budget");
  }
  assert.equal(f.upstream.mock.callCount(),0);
  assert.equal(Object.keys(f.db.get("svc:routes").keys).length,0);
  assert.equal(f.writes.length,0);
  assert.equal((await f.call("routes",["2:900"])).status,400);
  assert.equal((await f.call("routes",["0:1"])).status,400);
});

test("TAGO 앱 응답 기한 경과 후 묶음의 남은 노선은 호출하지 않는다",async t=>{
  const f=fixture(t,()=>{f.tick(12_001);return ok()});
  const data=await f.read(ids.slice(0,5));
  assert.equal(data.upstreamCalls,1);
  assert.equal(data.results[0].status,200);
  assert.ok(data.results.slice(1).every(x=>x.reason==="busy" && x.status===503));
});

test("TAGO 중복 요청과 날짜 경계의 집계, 지연된 단일 캐시도 보존한다",async t=>{
  const f=fixture(t,()=>{f.tick(800);return ok()},Date.parse("2027-01-02T23:59:59.500+09:00"));
  const res=await Promise.all(Array.from({length:12},()=>f.read([ids[0],ids[1]])));
  assert.equal(f.upstream.mock.callCount(),2);
  assert.equal(f.db.get("svc:location").budget.calls,1);
  assert.ok(res.every(x=>x.results.length===2 && x.results.every(r=>r.status===200)));
  f.tick(2*minute);
  f.upstream.mock.mockImplementation(()=>new Response("<returnReasonCode>22</returnReasonCode>"));
  const stale=await f.read([ids[0],ids[2]]);
  assert.equal(stale.upstreamCalls,1);
  assert.equal(stale.results[0].reason,"upstream-code-22");
  assert.equal(stale.results[0].stale,true);
  assert.equal(stale.results[1].reason,"quota-backoff");
});

test("TAGO는 민감한 오류 코드와 과대 응답을 저장하거나 노출하지 않는다",async t=>{
  const f=fixture(t,()=>Response.json({response:{header:{resultCode:"untrusted-private-text"}}}));
  const resp=await f.publicRead("/tago/locations?routeIds="+ids[0]);
  assert.equal(resp.status,503);
  assert.doesNotMatch((await resp.text())+JSON.stringify([f.logs,[...f.db]]),/untrusted-private-text/);
  f.upstream.mock.mockImplementation(()=>Response.json({response:{header:{resultCode:"00"}}},{headers:{"Content-Length":"3000000"}}));
  assert.equal((await f.read([ids[1]])).results[0].status,503);
  assert.equal(f.db.has("e:location:"+ids[1]),false);
});

test("TAGO 실제 공개 경로는 기존 기본 페이지와 단건·묶음 공용 캐시를 유지한다",async t=>{
  const f=fixture(t,ok);
  const two=ids.slice(0,2);
  const r=await f.publicRead("/tago/locations?routeIds="+two.join(","));
  assert.equal(r.status,200);
  assert.equal((await r.json()).routes.length,2);
  assert.equal((await f.publicRead("/tago/location?routeId="+ids[0])).headers.get("X-Cache"),"HIT");
  assert.equal((await f.publicRead("/tago/routes")).status,200);
  assert.equal((await f.publicRead("/tago/routes?numOfRows=500&pageNo=1")).headers.get("X-Cache"),"HIT");
  assert.equal(f.upstream.mock.callCount(),3);
});

test("TAGO 연속 적중과 한도 소진 후 요청은 매번 전체 상태를 다시 쓰지 않는다",async t=>{
  const f=fixture(t,ok);
  await f.read([ids[0]]);
  const before=f.writes.length;
  for(let i=0;i<25;i++){
    f.tick(300);
    assert.equal((await f.read([ids[0]])).results[0].cache,"HIT");
  }
  assert.equal(f.writes.length,before);
  f.tick(8000);
  await f.read([ids[0]]);
  assert.equal(f.writes.length,before+1);
  f.db.get("svc:location").budget.calls=8500;
  for(const id of ids.slice(1,20)) assert.equal((await f.read([id])).results[0].reason,"daily-budget");
  assert.equal(f.writes.length,before+1);
  assert.equal(f.upstream.mock.callCount(),1);
});

test("TAGO 상태는 개별 노선·페이지를 읽지 않고 위치 및 노선별 한국 일일 한도를 나눈다",async t=>{
  const midnight=Date.parse("2027-01-03T00:00:00+09:00");
  let now=midnight;
  t.mock.method(Date,"now",()=>now);
  const upstream=t.mock.method(globalThis,"fetch",assert.fail);
  const reads=[], put=t.mock.fn(assert.fail);
  const row=(day,calls,blockedUntil=0)=>Object.freeze({
    budget:Object.freeze({day,calls,blockedUntil}),
    get keys(){throw Error("route keys must not be inspected");},
  });
  const rows=new Map([["svc:location",row("2027-01-02",8500,midnight+2000)],["svc:routes",row("2027-01-03",10)]]);
  const cache=new TagoCache({storage:{get:async k=>{reads.push(k);return rows.get(k);},put}},
    {get DATA_GO_KR_KEY(){throw Error("credential");}});
  const status=(suffix="",method="GET")=>cache.fetch(new Request("https://tago-cache/status"+suffix,{method}));
  const res=await status();
  assert.equal(res.headers.get("cache-control"),"private, no-store");
  assert.deepEqual(await res.json(),{
    location:{used:0,limit:8500,allowed:500,retryAt:midnight+2000,reason:"unavailable"},
    routes:{used:10,limit:40,allowed:10,retryAt:midnight+36*minute,reason:"quota"},
  });
  rows.set("svc:location",row("2027-01-03",500,midnight+60*minute));
  rows.set("svc:routes",row("2027-01-03",10,midnight+minute));
  assert.deepEqual(await (await status()).json(),{
    location:{used:500,limit:8500,allowed:500,retryAt:midnight+60*minute,reason:"unavailable"},
    routes:{used:10,limit:40,allowed:10,retryAt:midnight+36*minute,reason:"unavailable"},
  });
  now+=36*minute;
  rows.set("svc:location",row("2027-01-03","private"));
  assert.deepEqual(await (await status()).json(),{
    location:null,routes:{used:10,limit:40,allowed:11,retryAt:null,reason:null},
  });
  assert.equal((await status("?service=location&ids="+ids[0])).status,400);
  assert.equal((await status("","POST")).status,400);
  assert.deepEqual(reads,Array(3).fill(["svc:location","svc:routes"]).flat());
  assert.equal(put.mock.callCount(),0);
  assert.equal(upstream.mock.callCount(),0);
});
