// node --experimental-strip-types --test relay/check-hrfco.test.mjs
// Mock Worker + Durable Object boundaries. No network, disk DB or real keys.
import assert from "node:assert/strict";
import {test} from "node:test";
import {HrfcoCache,hrfcoCachedWaterlevel} from "./src/hrfco.ts";

const start=Date.parse("2027-03-01T00:00:00+09:00");
const minute=60_000;
const path="/hrfco/waterlevel";
const key="unit-test/only+secret";
const gauge="1101645";
const point={wlobscd:gauge,ymdhm:"202703010000",wl:"1.25",fw:"12"};
const station={wlobscd:gauge,obsnm:"탑동대교",attwl:"2.9"};
const reply=(...content)=>Response.json({content});
const flush=()=>new Promise(resolve=>setImmediate(resolve));

function fixture(t) {
  t.mock.timers.enable({apis:["Date","setTimeout"],now:start});
  const db=new Map(), waiting=[], targets=[], logs=[];
  t.mock.method(console,"error",(...args)=>logs.push(args));
  const state={
    storage:{
      get:async k=>structuredClone(db.get(k)),
      put:async(k,v)=>db.set(k,structuredClone(v)),
    },
    waitUntil:pending=>waiting.push(pending),
  };
  const source={levels:()=>reply(point),info:()=>reply(station),reads:0,metadata:0,modes:[]};
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    assert.equal(opts.redirect,"manual");
    assert.equal(new URL(url).hostname,"api.hrfco.go.kr");
    if(url.endsWith("/waterlevel/info.json")){
      source.metadata++;
      return source.info();
    }
    source.reads++;
    source.modes.push(url.endsWith("/"+gauge+".json")?"latest":"period");
    assert.ok(url.includes("/waterlevel/list/10M/"+gauge));
    return source.levels();
  });
  const make=()=>new HrfcoCache(state,{HRFCO_API_KEY:key});
  let object=make();
  const env={HRFCO_API_KEY:key,HRFCO_CACHE:{
    idFromName:name=>name,
    get:(id,options)=>({fetch:url=>{
      targets.push([id,options.locationHint,url]);
      return object.fetch(new Request(url));
    }}),
  }};
  const read=(origin="https://icn.invalid",query="")=>hrfcoCachedWaterlevel(
    new URL(origin+path+query),env,state,{"Access-Control-Allow-Origin":"*"});
  const finish=async()=>{while(waiting.length)await Promise.all(waiting.splice(0))};
  const status=async()=>{
    const before=structuredClone(db);
    const totals=[source.reads,source.metadata,waiting.length];
    const response=await object.fetch(new Request("https://gauge.internal/status"));
    assert.equal(response.status,200);
    assert.match(response.headers.get("Cache-Control"),/no-store/);
    const payload=await response.json();
    assert.deepEqual(Object.keys(payload),["water"]);
    assert.deepEqual(db,before);
    assert.deepEqual([source.reads,source.metadata,waiting.length],totals);
    return payload.water;
  };
  return {read,status,source,logs,db,targets,waiting,finish,restore:()=>{object=make()}};
}

test("같은 관측소의 여러 지역·동시 요청은 APAC 한 곳에서 10분간 공유하고 재시작 후에도 보존한다",async t=>{
  const f=fixture(t);
  assert.equal((await f.read("https://iad.invalid","?station=other")).status,400);
  assert.equal(f.targets.length,0);
  const results=await Promise.all(Array.from({length:8},(_,i)=>f.read("https://edge"+i+".invalid")));
  assert.equal(f.source.reads,1);
  assert.equal(f.source.metadata,1);
  assert.ok(f.targets.every(([id,region,url])=>id==="hrfco-1101645" && region==="apac" && new URL(url).pathname===path && !new URL(url).search));
  for(const response of results){
    assert.equal(response.status,200);
    assert.equal(response.headers.get("Access-Control-Allow-Origin"),"*");
    const body=await response.json();
    assert.equal(body.currentLevel,1.25);
    assert.equal(body.gauge.code,gauge);
    assert.equal(body.stale,false);
    assert.equal(body.observedAt,"2027-03-01T00:00:00+09:00");
  }
  await f.finish();
  f.restore();
  t.mock.timers.tick(10*minute-1);
  assert.equal((await f.read()).headers.get("X-Cache"),"HIT");
  assert.equal(f.source.reads,1);
  t.mock.timers.tick(1);
  f.source.levels=()=>reply({...point,ymdhm:"202703010010",wl:"1.45"},point);
  const fresh=await (await f.read()).json();
  assert.equal(fresh.currentLevel,1.45);
  assert.equal(fresh.thresholds.attention,2.9);
  assert.equal(f.source.reads,2);
  assert.equal(f.source.metadata,1);
  t.mock.timers.tick(24*60*minute);
  f.source.levels=()=>reply({...point,ymdhm:"202703020010"});
  await f.read();
  assert.equal(f.source.metadata,2);
  await f.finish();
});

test("하류 8초 시간 초과 후에도 관측값을 보존하고 보조 정보가 늦어도 수위는 즉시 반환한다",async t=>{
  const f=fixture(t);
  let levels,info;
  f.source.levels=()=>new Promise(resolve=>{levels=resolve});
  f.source.info=()=>new Promise(resolve=>{info=resolve});
  const abandoned=f.read();
  await flush();
  assert.ok(f.waiting.length>0);
  t.mock.timers.tick(5000);
  const early=await abandoned;
  assert.equal(early.status,503);
  assert.equal(early.headers.get("Retry-After"),"10");
  assert.equal((await early.json()).diagnostic.reason,"pending");
  t.mock.timers.tick(3100);
  levels(reply(point));
  await flush();
  const first=await (await f.read()).json();
  assert.equal(first.currentLevel,1.25);
  assert.equal(first.diagnostic,undefined);
  assert.equal(first.thresholds,null);
  f.restore();
  const cached=await f.read("https://iad.invalid");
  assert.equal(cached.headers.get("X-Cache"),"HIT");
  assert.equal(f.source.reads,1);
  info(reply(station));
  await f.finish();
  assert.equal((await (await f.read()).json()).thresholds.attention,2.9);
});

test("느린 갱신은 5초 뒤 이전 관측으로 응답하고 늦은 정상값을 교체한다",async t=>{
  const f=fixture(t);
  await f.read();
  t.mock.timers.tick(10*minute);
  let resume;
  f.source.levels=()=>new Promise(resolve=>{resume=resolve});
  const response=f.read();
  await flush();
  t.mock.timers.tick(5000);
  const prior=await (await response).json();
  assert.equal(prior.stale,true);
  assert.equal(prior.fetchedAt,new Date(start).toISOString());
  assert.equal((await (await f.read()).json()).stale,true);
  resume(reply({...point,ymdhm:"202703010010",wl:"1.8"}));
  await f.finish();
  const newer=await (await f.read()).json();
  assert.equal(newer.stale,false);
  assert.equal(newer.currentLevel,1.8);
  assert.equal(f.source.reads,2);
});

test("관측소 불일치·잘못된 날짜·미래값·1시간 지난 값은 캐시하지 않는다",async t=>{
  const f=fixture(t);
  f.source.levels=()=>reply({...point,wlobscd:"1234567"},
    ...["202702290000","202702282400","202703010010","202702282300"].map(ymdhm=>({...point,ymdhm})));
  assert.equal((await f.read()).status,503);
  assert.equal(f.db.has("sample"),false);
  const attempts=f.source.reads;
  f.restore();
  assert.equal((await f.read()).status,503);
  assert.equal(f.source.reads,attempts);
});

test("장애 시 관측 후 1시간 미만만 stale로 제공하고 응답·저장소·로그에 비밀을 남기지 않는다",async t=>{
  const f=fixture(t);
  f.source.info=()=>reply({...station,obsnm:key,addr:encodeURIComponent(key)});
  await f.read();
  await f.finish();
  f.source.levels=()=>new Response(key,{status:403});
  t.mock.timers.tick(60*minute-1);
  const old=await f.read();
  const raw=await old.text();
  assert.equal(JSON.parse(raw).stale,true);
  assert.equal(JSON.parse(raw).diagnostic.reason,"http-403");
  assert.equal(old.headers.get("X-Cache"),"STALE");
  t.mock.timers.tick(1);
  const expired=await f.read();
  assert.equal(expired.status,503);
  assert.equal((await expired.clone().json()).diagnostic.reason,"http-403");
  assert.equal(f.source.reads,2);
  const all=JSON.stringify([raw,await expired.text(),[...f.db],f.logs,f.targets]);
  for(const secret of [key,encodeURIComponent(key)])assert.equal(all.includes(secret),false);
});

test("새 조회에서 더 과거 자료만 오면 이전 정상값과 확인 시각을 보존한다",async t=>{
  const f=fixture(t);
  await f.read();
  t.mock.timers.tick(10*minute);
  f.source.levels=()=>reply({...point,ymdhm:"202702282350",wl:"9.99"});
  const prior=await (await f.read()).json();
  assert.equal(prior.currentLevel,1.25);
  assert.equal(prior.stale,true);
  assert.equal(prior.fetchedAt,new Date(start).toISOString());
  f.restore();
  t.mock.timers.tick(10*minute-1);
  assert.equal((await f.read()).headers.get("X-Cache"),"STALE");
  assert.equal(f.source.reads,2);
});

test("응답 원문과 키 없이 실패 이유와 다음 시도까지의 시간만 저장한다",async t=>{
  const f=fixture(t);
  const failures=[
    ["timeout",()=>{throw new DOMException(key,"TimeoutError")}],
    ["network",()=>{throw new Error(key)}],
    ["http-401",()=>new Response(key,{status:401})],
    ["http-429",()=>new Response(key,{status:429})],
    ["http-5xx",()=>new Response(key,{status:503})],
    ["invalid-response",()=>new Response(key)],
    ["no-recent-observation",()=>reply({...point,ymdhm:"202702280000"})],
  ];
  for(const [reason,read] of failures){
    const at=new Date().toISOString();
    const initial=f.source.reads;
    f.source.levels=read;
    const result=await f.read();
    assert.equal(result.status,503);
    assert.equal(result.headers.get("Retry-After"),"600");
    assert.deepEqual(await result.json(),{
      error:"Water level unavailable",
      diagnostic:{reason,attemptedAt:at,retryAfterSeconds:600},
    });
    await f.finish();
    f.restore();
    t.mock.timers.tick(10*minute-1);
    const replay=await f.read();
    assert.equal(replay.headers.get("Retry-After"),"1");
    assert.deepEqual((await replay.json()).diagnostic,{reason,attemptedAt:at,retryAfterSeconds:1});
    assert.equal(f.source.reads,initial+1);
    assert.equal(JSON.stringify([[...f.db],f.logs]).includes(key),false);
    t.mock.timers.tick(1);
  }
  f.source.levels=()=>reply({...point,ymdhm:"202703010110"});
  const recovered=await f.read();
  assert.equal(recovered.status,200);
  assert.equal((await recovered.json()).diagnostic,undefined);
});

test("진행 중 표시 뒤 실제 시간 초과 진단으로 바뀌고 중복 호출하지 않는다",async t=>{
  const f=fixture(t);
  let fail;
  f.source.levels=()=>new Promise((_,reject)=>{fail=reject});
  const read=f.read();
  await flush();
  t.mock.timers.tick(5000);
  assert.equal((await (await read).json()).diagnostic.reason,"pending");
  t.mock.timers.tick(7000);
  fail(new DOMException(key,"TimeoutError"));
  await f.finish();
  f.restore();
  assert.deepEqual((await (await f.read()).json()).diagnostic,{
    reason:"timeout",attemptedAt:new Date(start).toISOString(),retryAfterSeconds:588,
  });
  assert.equal(f.source.reads,1);
});

test("진행 중 대기 종료 시각에도 중계기 재시작이 원기관 10분 제한을 풀지 않는다", async t=>{
  const f=fixture(t);
  f.db.set("attempt",{at:start,reason:"pending"});
  t.mock.timers.tick(5000);
  assert.equal((await f.read()).headers.get("Retry-After"),"10");
  f.restore();
  t.mock.timers.tick(10000);
  const response=await f.read();
  assert.equal(response.headers.get("Retry-After"),"585");
  assert.equal((await response.json()).diagnostic.reason,"interrupted");
  assert.equal(f.source.reads,0);
  t.mock.timers.tick(585000);
  f.source.levels=()=>reply({...point,ymdhm:"202703010010"});
  assert.equal((await f.read()).status,200);
  assert.equal(f.source.reads,1);
  await f.finish();
});

test("기존 숫자 형태의 시도 기록도 배포 뒤 남은 제한시간을 보존한다",async t=>{
  const f=fixture(t);
  f.db.set("attempt",start-minute);
  const response=await f.read();
  assert.equal(response.status,503);
  assert.equal(response.headers.get("Retry-After"),"540");
  assert.equal((await response.json()).diagnostic.reason,"unavailable");
  assert.equal(f.source.reads,0);
});

test("수위 429 대기는 재시작해도 유지하고 남은 시간을 같은 값으로 전달한다",async t=>{
  const f=fixture(t);
  f.source.levels=()=>new Response(key,{status:429,headers:{"Retry-After":new Date(start+120*minute).toUTCString()}});
  const first=await f.read();
  assert.equal(first.headers.get("Retry-After"),"7200");
  await f.finish();
  f.restore();
  t.mock.timers.tick(10*minute);
  const again=await f.read();
  assert.equal(again.headers.get("Retry-After"),"6600");
  assert.equal((await again.json()).diagnostic.reason,"http-429");
  assert.equal(f.source.reads,1);
  f.source.levels=()=>reply({...point,ymdhm:"202703010200"});
  t.mock.timers.tick(110*minute);
  const recovered=await f.read();
  assert.equal(recovered.status,200);
  assert.equal(f.source.reads,2);
});

test("수위 관측소 설명 요청에 429가 발생해도 수위는 갱신하고 설명은 대기한다",async t=>{
  const f=fixture(t);
  f.source.info=()=>new Response(key,{status:429,headers:{"Retry-After":"7200"}});
  assert.equal((await f.read()).status,200);
  await f.finish();
  f.restore();
  t.mock.timers.tick(60*minute);
  f.source.levels=()=>reply({...point,ymdhm:"202703010100"});
  assert.equal((await f.read()).status,200);
  await f.finish();
  assert.equal(f.source.metadata,1);
  assert.equal(f.source.reads,2);
  t.mock.timers.tick(60*minute);
  f.source.info=()=>reply(station);
  f.source.levels=()=>reply({...point,ymdhm:"202703010200"});
  await f.read();
  await f.finish();
  assert.equal(f.source.metadata,2);
  assert.equal((await (await f.read()).json()).thresholds.attention,2.9);
  assert.equal(JSON.stringify([[...f.db],f.logs]).includes(key),false);
});

test("수위 진단은 시도와 표본만 읽고 사용량·지점·본문·예외를 전송하지 않는다", async t=>{
  t.mock.timers.enable({apis:["Date"],now:start});
  const calls=t.mock.method(globalThis,"fetch",()=>assert.fail("provider call"));
  const reads=[];
  const storage={
    async get(k){reads.push(k);},
    async put(){assert.fail("write");},
  };
  const object=new HrfcoCache({storage,waitUntil(){assert.fail("background task");}},{});
  const get=(q="",method="GET")=>object.fetch(new Request("https://gauge.internal/status"+q,{method}));
  assert.equal((await get("?station=other")).status,400);
  assert.equal((await get("","POST")).status,400);
  assert.deepEqual(reads,[]);
  assert.deepEqual(await (await get()).json(),{water:{reason:null}});
  assert.deepEqual(reads,["sample","attempt"]);
  storage.get=async()=>{throw Error(key);};
  const outage=await get();
  assert.equal(outage.status,503);
  assert.deepEqual(await outage.json(),{});
  assert.equal(calls.mock.callCount(),0);
});

test("이전 수위 표본과 최근 실패·장기 대기를 구별하며 재시작 뒤에도 추가 요청을 보내지 않는다",async t=>{
  const f=fixture(t);
  f.source.levels=()=>reply({...point,ymdhm:"202702282340"},{...point,ymdhm:"202702282350"});
  await f.read();
  await f.finish();
  f.restore();
  const old={successAt:start,observedAt:start-10*minute,count:2};
  assert.deepEqual(await f.status(),{...old,attemptedAt:start,retryAt:start+10*minute,reason:null});
  t.mock.timers.tick(10*minute);
  f.source.levels=()=>new Response(key,{status:429,headers:{"Retry-After":"7200"}});
  await f.read();
  await f.finish();
  f.restore();
  assert.deepEqual(await f.status(),{...old,attemptedAt:start+10*minute,retryAt:start+130*minute,reason:"quota"});
  t.mock.timers.tick(120*minute);
  assert.deepEqual(await f.status(),{...old,attemptedAt:start+10*minute,reason:"quota"});
  assert.equal(f.source.reads,2);
  assert.equal(f.source.metadata,1);
  f.source.levels=()=>reply({...point,ymdhm:"202703010210"});
  await f.read();
  await f.finish();
  const now=Date.now();
  assert.deepEqual(await f.status(),{attemptedAt:now,successAt:now,observedAt:now,count:1,retryAt:now+10*minute,reason:null});
});

test("수위 진단은 과거 숫자형 시도·진행 중·중단·실패를 구분하고 허용한 값만 노출한다",async t=>{
  const f=fixture(t);
  const times={attemptedAt:start,retryAt:start+10*minute};
  f.db.set("attempt",start);
  assert.deepEqual(await f.status(),{...times,reason:"unavailable"});
  f.db.set("attempt",{at:start,reason:"pending"});
  assert.deepEqual(await f.status(),{...times,reason:null});
  t.mock.timers.tick(15_000);
  assert.deepEqual(await f.status(),{...times,reason:"unavailable"});
  f.db.set("sample",{code:"other",series:[{observedAt:"2027-03-01T00:00:00+09:00",level:1}],fetched:start});
  for(const [raw,reason] of [["http-401","denied"],["http-403","denied"],["timeout","timeout"],
    ["http-5xx","unavailable"],["network","unavailable"],[key,"unavailable"]]){
    f.db.set("attempt",{at:start,reason:raw,retryAt:key});
    assert.deepEqual(await f.status(),{...times,reason});
  }
  assert.equal(f.source.reads,0);
  assert.equal(f.source.metadata,0);
});

test("기간 요청이 멈추면 재시작 후 다음 배정에서만 단건을 조회하고 성공하면 기간으로 복귀한다",async t=>{
  const f=fixture(t);
  f.source.levels=()=>{throw new DOMException(key,"TimeoutError")};
  assert.equal((await f.read()).status,503);
  await f.finish();
  assert.equal((await f.status()).timeoutAt,"period-headers");
  f.restore();
  t.mock.timers.tick(10*minute-1);
  await f.read();
  assert.deepEqual(f.source.modes,["period"]);
  t.mock.timers.tick(1);
  f.source.levels=()=>reply({...point,ymdhm:"202703010010"});
  const batch=await Promise.all(Array.from({length:25},()=>f.read()));
  assert.ok(batch.every(r=>r.status===200));
  await f.finish();
  assert.equal((await f.status()).timeoutAt,undefined);
  assert.deepEqual(f.source.modes,["period","latest"]);
  f.restore();
  t.mock.timers.tick(10*minute);
  f.source.levels=()=>reply({...point,ymdhm:"202703010020"});
  await f.read();
  assert.deepEqual(f.source.modes,["period","latest","period"]);
});

test("단건도 실패하면 전송 단계를 내부에만 남기고 한 회차에 하나만 요청한다",async t=>{
  const f=fixture(t);
  f.source.levels=()=>reply();
  await f.read();
  await f.finish();
  f.restore();
  t.mock.timers.tick(10*minute);
  f.source.levels=()=>new Response(new ReadableStream({
    start(c){c.error(new DOMException(key,"TimeoutError"));}
  }));
  const result=await f.read();
  await f.finish();
  const data=await result.json();
  assert.equal(data.diagnostic.reason,"timeout");
  assert.equal(data.diagnostic.timeoutAt,undefined);
  assert.equal((await f.status()).timeoutAt,"latest-body");
  assert.equal(JSON.stringify([data,[...f.db],await f.status()]).includes(key),false);
  t.mock.timers.tick(10*minute);
  f.source.levels=()=>reply({...point,ymdhm:"202702282200"});
  assert.equal((await f.read()).status,503);
  assert.deepEqual(f.source.modes,["period","latest","period"]);
});
