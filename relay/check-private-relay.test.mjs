// In-process requests only. No real credentials, stores or upstream requests.
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {test} from "node:test";
import {relayToken, authorized} from "./test-auth.mjs";

registerHooks({resolve(name, ctx, next) {
  if (ctx.parentURL?.includes("/relay/src/") && name.startsWith("./") && !name.endsWith(".ts"))
    return next(name + ".ts",ctx);
  return next(name,ctx);
}});
const {default:worker} = await import("./src/index.ts");
const {providerFetch} = await import("../src/lib/live/proxy.ts");
const origin = "https://osan-twin-data.under-09.workers.dev";
const paths = [
  "/gbis/arrival", "/gbis/location", "/tago/location", "/tago/locations", "/tago/routes",
  "/its/traffic", "/its/events", "/its/cameras", "/its/status", "/ops/status", "/airkorea", "/hrfco/waterlevel",
  "/kma/ncst", "/kma/ultrafcst", "/kma/vilage", "/nmc/clinic", "/nmc/pharmacy", "/safekorea/sms",
];

test("18개 중계 경로에서 인증 전에 캐시, 호출 제한기, 외부 API를 사용하지 않는다", async t => {
  const reads = [];
  const env = new Proxy({OSAN_RELAY_TOKEN:relayToken},{
    get(target, key) {
      reads.push(key);
      return target[key];
    },
  });
  t.mock.method(globalThis,"fetch",()=>assert.fail("network"));
  const invoke = (path,headers) => worker.fetch(new Request(origin+path,{headers}),env,{});
  for (const path of paths) {
    for (const headers of [undefined,{Authorization:"Bearer "+"a".repeat(64)},
      {Authorization:"Bearer " + relayToken.slice(1)}, {cookie:"token="+relayToken}]) {
      const resp = await invoke(path,headers);
      assert.equal(resp.status,403,path);
      assert.equal(resp.headers.get("Cache-Control"),"no-store");
      assert.equal(resp.headers.get("Access-Control-Allow-Origin"),null);
      assert.ok(!(await resp.text()).includes(relayToken));
    }
  }
  assert.equal((await invoke("/its/traffic?key="+relayToken)).status,403);
  assert.deepEqual([...new Set(reads)],["OSAN_RELAY_TOKEN"]);
  assert.equal((await invoke("/unknown")).status,404);
  for (const key of ["",undefined,"fake"]) {
    env.OSAN_RELAY_TOKEN = key;
    assert.equal((await worker.fetch(authorized(origin+"/kma/ncst"),env,{})).status,503);
    assert.deepEqual(await (await invoke("/health")).json(),{ok:true});
  }
  assert.equal(globalThis.fetch.mock.callCount(),0);
});

test("운영 서버의 고정 주소로만 인증하고 전달하는 데이터에서 비밀 값을 제외한다", async t => {
  const before = process.env;
  process.env = {...before, VERCEL:"1", VERCEL_ENV:"production", OSAN_RELAY_TOKEN: relayToken};
  t.after(()=>{process.env=before;});
  const calls = [];
  t.mock.method(globalThis,"fetch",async (url,init)=>{
    calls.push({url,init});
    if (!url.startsWith(origin+"/")) return Response.json({});
    assert.equal(init.redirect,"error");
    assert.equal(init.cache,"no-store");
    assert.equal(init.headers.get("Authorization"),"Bearer "+relayToken);
    assert.equal(init.headers.get("Accept"),"application/json");
    assert.ok(!url.includes(relayToken));
    const internal = { OSAN_RELAY_TOKEN: relayToken, RATE_LIMITER:{limit:async()=>({success:false})} };
    return worker.fetch(new Request(url,init),internal,{});
  });
  const init = {headers:{Accept:"application/json"}};
  for (const path of paths) {
    const reply = await providerFetch(origin+path,init);
    assert.ok([400,429,503].includes(reply.status),path+" "+reply.status);
    assert.ok(!(await reply.text()).includes(relayToken));
  }
  assert.equal(calls.length,paths.length);
  for (const host of ["https://other.invalid",origin+".invalid","http://osan-twin-data.under-09.workers.dev",origin+"@other.invalid"]) {
    await providerFetch(host+"/its/traffic",init);
    assert.equal(new Headers(calls.at(-1).init.headers).get("Authorization"),null);
  }
  const count=calls.length;
  await assert.rejects(providerFetch(origin+"/not-supported",init),/unavailable/);
  await assert.rejects(providerFetch(origin+"/its/traffic",{method:"POST"}),/unavailable/);
  for (const config of [{VERCEL_ENV:"preview"},{VERCEL_ENV:"development"},{VERCEL:"0"},{OSAN_RELAY_TOKEN:""}]) {
    process.env = {...before, VERCEL:"1", VERCEL_ENV:"production", OSAN_RELAY_TOKEN:relayToken, ...config};
    await assert.rejects(providerFetch(origin+"/its/traffic",init),/unavailable/);
  }
  assert.equal(calls.length,count);
});

test("인증된 상태 조회는 교통·돌발 캐시 통계만 읽고 관측을 요청하지 않는다",async t=>{
  const calls=[];
  t.mock.method(globalThis,"fetch",()=>assert.fail("upstream"));
  const env={OSAN_RELAY_TOKEN:relayToken,RATE_LIMITER:{limit:async()=>({success:true})},
    ITS_CACHE:{idFromName:id=>id,get:id=>({fetch:async url=>{
      calls.push([id,url]);
      return Response.json({used:id==="its-traffic"?13:4});
    }})}};
  const read=path=>worker.fetch(authorized(origin+path),env,{});
  assert.equal((await read("/its/status?force=1")).status,400);
  const res=await read("/its/status");
  assert.equal(res.status,200);
  assert.match(res.headers.get("Cache-Control"),/no-store/);
  assert.deepEqual(await res.json(),{traffic:{used:13},events:{used:4}});
  assert.deepEqual(calls,["traffic","events"].map(v=>["its-"+v,"https://its-cache/status?service="+v]));
  assert.equal(globalThis.fetch.mock.callCount(),0);
});

test("운영 상태는 정해진 집계만 한 번씩 읽고 장애를 격리하며 조회 인자를 받지 않는다", async t=>{
  t.mock.method(globalThis,"fetch",()=>assert.fail("provider"));
  const calls=[];
  const ns={
    idFromName:key=>key,
    get:id=>({fetch:async url=>{
      calls.push([id,url]);
      const fields={used:1,limit:12,allowed:4,successAt:-4,observedAt:1e20,count:0,
        attemptedAt:1234,retryAt:null,reason:relayToken,stationId:relayToken,video:relayToken};
      if (id==="osan-clinic") throw Error(relayToken);
      if (id==="osan-air") return new Response(relayToken,{status:503});
      return Response.json({arrival:fields,location:fields,routes:fields,cameras:fields,
        weather:fields,water:{reason:"timeout",timeoutAt:"latest-body"},pharmacy:fields,secret:relayToken});
    }}),
  };
  const env={OSAN_RELAY_TOKEN:relayToken,RATE_LIMITER:{limit:async()=>({success:true})},
    GBIS_CACHE:ns,TAGO_CACHE:ns,CAMERA_CACHE:ns,HRFCO_CACHE:ns,PUBLIC_READINGS_CACHE:ns};
  const invoke=p=>worker.fetch(authorized(origin+"/ops/status"+p),env,{});
  assert.equal((await invoke("?family=abc")).status,400);
  assert.equal(calls.length,0);
  const result=await invoke("");
  assert.equal(result.status,200);
  assert.match(result.headers.get("cache-control"),/no-store/);
  const safe={used:1,limit:12,allowed:4,count:0,attemptedAt:1234};
  assert.deepEqual(await result.json(),{gbisArrival:safe,gbisLocation:safe,tagoLocation:safe,tagoRoutes:safe,
    cameras:safe,water:{reason:"timeout",timeoutAt:"latest-body"},weather:safe,air:null,clinic:null,pharmacy:safe});
  assert.deepEqual(calls,[
    ["gbis","https://gbis-cache/status"],["tago","https://tago-cache/status"],
    ["osan-directory","https://camera-cache/status"],["hrfco-1101645","https://gauge.internal/status"],
    ...["kma","air","clinic","pharmacy"].map(x=>["osan-"+x,"https://readings.internal/status?family="+x]),
  ]);
  assert.equal(globalThis.fetch.mock.callCount(),0);
});
