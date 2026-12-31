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
  const source={levels:()=>reply(point),info:()=>reply(station),reads:0,metadata:0};
  t.mock.method(globalThis,"fetch",async(url,opts)=>{
    assert.equal(opts.redirect,"manual");
    assert.equal(new URL(url).hostname,"api.hrfco.go.kr");
    if(url.endsWith("/waterlevel/info.json")){
      source.metadata++;
      return source.info();
    }
    source.reads++;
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
  return {read,source,logs,db,targets,waiting,finish,restore:()=>{object=make()}};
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
  t.mock.timers.tick(8100);
  levels(reply(point));
  await flush();
  const first=await (await abandoned).json();
  assert.equal(first.currentLevel,1.25);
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
  assert.equal(old.headers.get("X-Cache"),"STALE");
  t.mock.timers.tick(1);
  const expired=await f.read();
  assert.equal(expired.status,503);
  assert.equal(f.source.reads,2);
  const all=JSON.stringify([raw,await expired.text(),[...f.db],f.logs,f.targets]);
  for(const secret of [key,encodeURIComponent(key)])assert.equal(all.includes(secret),false);
});
