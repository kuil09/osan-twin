// node --experimental-strip-types --test scripts/check-its.test.mjs
// No external network, persistent database, or real credentials.
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const harness = globalThis.itsTest = { credential: "", reads: 0, relayReads: 0 };
const fake = {
  "node:https": "export const get = (...args) => globalThis.itsTest.get(...args);",
  "@/lib/live/keys": "export const itsKey = () => globalThis.itsTest.credential;",
  "@/lib/db": "export const sql = (...args) => globalThis.itsTest.sql(...args);",
  "@/lib/live/proxy": "export const dataProxyBase = () => 'https://test.invalid';",
  "@/lib/live/sanitize": "export const fetchGatewayText = async () => ({ok:true, text:JSON.stringify(await globalThis.itsTest.relay())});",
};
registerHooks({
  resolve(name, context, next) {
    if (!context.parentURL?.includes("/live/its.ts")) return next(name, context);
    if (name === "@/lib/live/traffic-time") return next(new URL("./traffic-time.ts",context.parentURL).href, context);
    if (fake[name]) return {url:"data:text/javascript," + encodeURIComponent(fake[name]), shortCircuit:true};
    if (name === "@/lib/live/cache") {
      const url = new URL("./cache.ts",context.parentURL);
      url.search = new URL(context.parentURL).search;
      return {url:url.href,shortCircuit:true};
    }
    return next(name, context);
  },
});

let index = 0;
const worker = () => import("../src/lib/live/its.ts?instance=" + index++);
const sample = "test-only-fixture";
const kst = ms => new Date(ms + 9 * 3600_000).toISOString().slice(0,19).replace(/\D/g,"");
const item = { roadName:"시험로", speed:"27", createdDate:kst(Date.now()-70_000) };
const stale = { ...item,createdDate:kst(Date.now()-5*3600_000) };
const response = { response:{ header:{resultCode:"00"}, body:{ items:[item,stale] } } };
harness.relay = () => {
  harness.relayReads++;
  return {items:[item,stale],fetchedAt:new Date().toISOString(),stale:false};
};
harness.get = (opts,callback) => {
  harness.reads++;
  assert.equal(opts.hostname,"openapi.its.go.kr");
  assert.equal(opts.port,9443);
  assert.match(opts.path,/^\/newTrafficInfo\?/);
  const res = Object.assign(new EventEmitter(), {
    statusCode:harness.status, destroy(){}, setEncoding(){},
  });
  queueMicrotask(() => {
    callback(res);
    if (res.statusCode === 200) {
      res.emit("data", JSON.stringify(harness.body));
      res.emit("end");
    }
  });
  return new EventEmitter();
};

test("설정이 불완전하면 기존 중계를 쓰고 혼합 관측시각에서 최신 측정만 집계한다", async () => {
  process.env.DATA_PROXY_BASE="https://test.invalid";
  process.env.DATABASE_URL="fixture";
  harness.credential="";
  const a=await (await worker()).getItsTraffic();
  assert.equal(a.stale,false);
  assert.deepEqual(a.items,[item]);
  process.env.DATABASE_URL="";
  harness.credential=sample;
  assert.deepEqual((await (await worker()).getItsTraffic()).items,[item]);
  assert.equal(harness.reads,0);
  assert.equal(harness.relayReads,2);
});

test("독립 인스턴스가 한 번만 갱신하며 실패·상한 도달 시 이전 표본을 유지한다", async t => {
  const db = new PGlite();
  t.after(()=>db.close());
  await db.exec(readFileSync(new URL("../migrations/003_its_traffic.sql",import.meta.url),"utf8"));
  harness.sql=async(text,params)=>(await db.query(text,params)).rows;
  process.env.DATABASE_URL="fixture";
  process.env.DATA_PROXY_BASE="https://test.invalid";
  harness.credential=sample;
  harness.status=200;
  harness.body=response;
  const group=await Promise.all(Array.from({length:6},worker));
  await Promise.all(group.flatMap(w=>[w.getItsTraffic(),w.getItsTraffic()]));
  const first=await (await worker()).getItsTraffic();
  assert.equal(harness.reads,1);
  assert.equal(first.stale,false);
  assert.deepEqual(first.items,[item]);
  const reset=()=>db.exec("update its_traffic_refresh set attempted_at=now()-interval '5 hours'");
  for (const [status,body] of [[302,null],[200,{response:{body:{items:[{...item,roadName:sample}]}}}],[200,{body:{items:[stale]}}]]) {
    await reset();
    harness.status=status;
    harness.body=body;
    const before=harness.reads;
    assert.deepEqual((await (await worker()).getItsTraffic()).items,[item]);
    assert.deepEqual((await (await worker()).getItsTraffic()).items,[item]);
    assert.equal(harness.reads,before+1);
  }
  await reset();
  await db.exec("update its_traffic_refresh set calls=900");
  const count=harness.reads;
  assert.deepEqual((await (await worker()).getItsTraffic()).items,[item]);
  assert.equal(harness.reads,count);
  await db.exec("update its_traffic_refresh set month_kst='2020-01'");
  await (await worker()).getItsTraffic();
  const [state]=await harness.sql("select calls,snapshot from its_traffic_refresh");
  assert.equal(state.calls,1);
  assert.equal(JSON.stringify(state).includes(sample),false);
});

test("중계는 HTTPS만 사용하며 리디렉션과 거부를 구분하고 쿼리를 공개하지 않는다", async t => {
  const { ItsCache } = await import("../relay/src/its.ts");
  let state;
  const storage={ get:async()=>state,put:async(_,s)=>{state=structuredClone(s);} };
  const ports=[];
  t.mock.method(globalThis,"fetch",async(input,init)=>{
    const url=new URL(input);
    ports.push([url.protocol,url.port,init.redirect]);
    return new Response(sample,{status:ports.length===1?302:403,headers:{Location:"https://test.invalid/"+sample}});
  });
  const relay=new ItsCache({storage},{ITS_API_KEY:sample});
  const page=await relay.fetch(new Request("https://test.invalid/?service=traffic"));
  assert.equal(page.status,503);
  const body=await page.json();
  assert.equal(body.reason,"https:9443 HTTP 302; https:443 HTTP 403");
  assert.deepEqual(ports,[["https:","9443","manual"],["https:","","manual"]]);
  assert.equal(state.calls,2);
  assert.equal(JSON.stringify([state,body]).includes(sample),false);
  await relay.fetch(new Request("https://test.invalid/?service=traffic"));
  assert.equal(ports.length,2);
});

test("중계는 월중 허용량이 소진되면 추가 호출과 만료 표본 노출을 막는다", async t => {
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2027-03-16T12:00:00+09:00")});
  const { ItsCache } = await import("../relay/src/its.ts");
  let state = {
    calls:899, failures:0, nextAttemptAt:0,
    month:new Date(Date.now()+9*3600_000).toISOString().slice(0,7),
    snapshot:{fetchedAt:new Date(Date.now()-5*3600_000).toISOString(),upstream:response,count:2},
  };
  const storage={get:async()=>state,put:async(_,s)=>{state=structuredClone(s);}};
  const send=t.mock.method(globalThis,"fetch",async()=>new Response("",{status:302}));
  const relay=new ItsCache({storage},{ITS_API_KEY:sample});
  const body=await (await relay.fetch(new Request("https://test.invalid/?service=traffic"))).json();
  assert.equal(send.mock.callCount(),0);
  assert.equal(body.stale,true);
  assert.equal(state.calls,899);
  assert.deepEqual(body.items,[]);
  assert.equal(JSON.stringify([state,body]).includes(sample),false);
});
const boundary=Date.parse("2027-03-01T00:02:00+09:00");
const at=offset=>new Date(boundary+offset).toISOString();
const road=(offset,speed)=>({roadName:"경기대로",speed:String(speed),createdDate:kst(boundary+offset)});
function relayFixture(t, read) {
  t.mock.timers.enable({apis:["Date"],now:boundary});
  process.env.DATA_PROXY_BASE="https://test.invalid";
  process.env.DATABASE_URL="";
  return t.mock.method(harness,"relay",read);
}

test("#144 캐시를 다시 읽을 때 10분 된 링크만 제거하고 도로 평균과 관측 시각을 다시 계산한다",async t=>{
  const a=road(-599_000,10), b=road(-590_000,42), c=road(-580_000,60);
  const checked=at(-2_000);
  const load=relayFixture(t,()=>({items:[c,a,b],fetchedAt:checked,observedAt:checked,ageSeconds:2}));
  const {getItsTraffic,roadAverages}=await worker();
  async function verify(offset,speed,count,age) {
    const feed=await getItsTraffic();
    assert.equal(feed.count,count);
    assert.equal(feed.fetchedAt,at(offset));
    assert.equal(feed.ageSeconds,age);
    assert.deepEqual(roadAverages(feed.items),[{road:"경기대로",speed}]);
  }
  await verify(-599_000,37,3,599);
  t.mock.timers.tick(999);
  await verify(-599_000,37,3,599);
  t.mock.timers.tick(1);
  await verify(-590_000,51,2,591);
  t.mock.timers.tick(9_000);
  await verify(-580_000,60,1,590);
  t.mock.timers.tick(10_000);
  assert.equal(await getItsTraffic(),null);
  assert.equal(load.mock.callCount(),1);
});

test("#144 잘못된 달력 날짜·24시·미래·수집 뒤 측정·시각 누락은 캐시 안에서도 되살리지 않는다",async t=>{
  const good=road(-10_000,44);
  // Both strings normalize to March 1 at 00:00 via Date.parse alone.
  const invalid=["20270229000000","20270228240000","2027030100",undefined,null,""];
  const rows=[...invalid.map(createdDate=>({...good,createdDate})),road(1_000,1),road(-1_000,2),good];
  const load=relayFixture(t,()=>({fetchedAt:at(-5_000),items:rows}));
  const {getItsTraffic}=await worker();
  assert.deepEqual((await getItsTraffic()).items,[good]);
  t.mock.timers.tick(30_000);
  assert.deepEqual((await getItsTraffic()).items,[good]);
  assert.equal(load.mock.callCount(),1);
  load.mock.mockImplementation(()=>({items:rows.slice(0,-1),fetchedAt:at(-5_000)}));
  assert.equal(await (await worker()).getItsTraffic(),null);
  for (const fetchedAt of [undefined,"",at(31_000),at(-600_000)]) {
    load.mock.mockImplementation(()=>({items:[good],fetchedAt}));
    assert.equal(await (await worker()).getItsTraffic(),null);
  }
});

test("#144 돌발 0건은 이전 통제 해제이며 실패시 마지막 유효 표본만 재사용한다",async t=>{
  const incident={roadName:"경기대로",message:"임시 통제"};
  const load=relayFixture(t,()=>({items:[incident],fetchedAt:at(-539_000)}));
  const {getItsEvents}=await worker();
  const initial=await getItsEvents();
  assert.deepEqual(initial.items,[incident]);
  t.mock.timers.tick(60_000);
  load.mock.mockImplementation(()=>{throw Error("offline")});
  const prior={...initial,refreshFailed:true};
  assert.deepEqual(await Promise.all([getItsEvents(),getItsEvents()]),[prior,prior]);
  assert.equal(load.mock.callCount(),2);
  t.mock.timers.tick(1_000);
  assert.equal(await getItsEvents(),null);
  assert.equal(load.mock.callCount(),2);
  t.mock.timers.tick(58_999);
  assert.equal(await getItsEvents(),null);
  assert.equal(load.mock.callCount(),2);
  t.mock.timers.tick(1);
  load.mock.mockImplementation(()=>({fetchedAt:at(120_000),items:[incident]}));
  assert.deepEqual((await getItsEvents()).items,[incident]);
  t.mock.timers.tick(60_000);
  load.mock.mockImplementation(()=>({fetchedAt:at(180_000),body:{items:[]}}));
  const clear=await getItsEvents();
  assert.deepEqual(clear,{items:[],fetchedAt:at(180_000),stale:false});
  assert.deepEqual(await getItsEvents(),clear);
  assert.equal(load.mock.callCount(),4);
  for(const invalid of [{},{items:null},{items:[],error:"offline"},{items:[],unavailable:true},
    {items:[],stale:true},{items:[],fetchedAt:at(181_000)},{items:[],fetchedAt:undefined}]){
    load.mock.mockImplementation(()=>({fetchedAt:at(180_000),...invalid}));
    assert.equal(await (await worker()).getItsEvents(),null);
  }
});

test("단독 SQL은 한국 월말의 900번째 시도와 다음 달 5분 대기 경계를 지킨다",async t=>{
  const db=new PGlite();
  t.after(()=>db.close());
  await db.exec(readFileSync(new URL("../migrations/003_its_traffic.sql",import.meta.url),"utf8"));
  // Freeze PostgreSQL's clock only. Preserve the actual reservation query.
  const monthStart=Date.parse("2027-04-01T00:00:00+09:00");
  let now=monthStart-6*60_000;
  harness.sql=async(text,params)=>{
    const sql=text.replaceAll("now()", "'"+new Date(now).toISOString()+"'::timestamptz");
    return (await db.query(sql,params)).rows;
  };
  process.env.DATABASE_URL="fixture";
  harness.credential=sample;
  harness.status=503;
  await db.exec("update its_traffic_refresh set month_kst='2027-03', calls=899");
  const calls=async()=> (await harness.sql("select calls from its_traffic_refresh"))[0].calls;
  const before=harness.reads;
  const load=async()=> (await worker()).getItsTraffic();
  await Promise.all([load(),load()]);
  assert.equal(harness.reads,before+1);
  assert.equal(await calls(),900);
  now=monthStart-1;
  await load();
  assert.equal(harness.reads,before+1);
  assert.equal(await calls(),900);
  now=monthStart;
  await load();
  assert.equal(await calls(),1);
  now+=5*60_000-1;
  await load();
  assert.equal(await calls(),1);
  now+=1;
  await load();
  assert.equal(await calls(),2);
  assert.equal(harness.reads,before+3);
});
