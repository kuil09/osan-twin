// Offline contract checks. All provider URLs, clocks and tokens are fixtures.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const src = new URL("../src/", import.meta.url);
const fake = source => ({ url: "data:text/javascript," + encodeURIComponent(source), shortCircuit: true });
registerHooks({ resolve(id, ctx, next) {
  if (!ctx.parentURL?.startsWith(src.href)) return next(id, ctx);
  if (id === "next/server") return fake("export const NextResponse = Response");
  if (id === "@/lib/data") return fake("export const readDataJson = () => { throw Error('Unexpected geometry request') }");
  if (id === "@/lib/live/kma") return fake("export const nextKmaIssue=()=>Infinity; export const getKmaWeather = async () => globalThis.feedWeather()");
  if (id === "@/lib/live/keys") return fake("export const itsKey=()=>'',airKoreaKey=itsKey,kmaKey=itsKey,hrfcoKey=itsKey");
  if (id === "@/lib/live/water") return fake("export const waterCacheTtl=n=>n,waterRetrySeconds=()=>undefined,waterRelayUrl=()=>'',getWaterLevel=()=>{throw Error('Unexpected water request')}");
  if (id.startsWith("@/")) return next(new URL(id.slice(2) + ".ts", src).href, ctx);
  return next(id, ctx);
}});
const { GET: feeds } = await import("../src/app/api/feeds/route.ts");
const { GET: traffic } = await import("../src/app/api/traffic/route.ts");
const { GET: incidents } = await import("../src/app/api/its/route.ts");
const host = "osan-twin.vercel.app";
const request = path => new Request("https://app.invalid/api/" + path, { headers: { host } });
const snapshot = async () => {
  const res = await feeds(request("feeds"));
  assert.equal(res.headers.get("cache-control"), "no-store");
  const rows = (await res.json()).feeds;
  return Object.fromEntries(rows.map(row => [row.id, row]));
};
const stamp = age => new Date(Date.now() - age).toISOString();
const road = (age=0, speed=50) => Response.json({ fetchedAt: stamp(0), items: [{
  roadName: "경기대로", speed: String(speed),
  createdDate: new Date(Date.now() - age + 9*3_600_000).toISOString().slice(0,19).replace(/\D/g, ""),
}] });
const events = (items=[], age=0) => Response.json({ fetchedAt: stamp(age), items });
function fixture(t, hour, reply) {
  const start = Date.UTC(2027, 0, 2, hour);
  let now = start;
  t.mock.method(Date, "now", () => now);
  const original = process.env;
  process.env = { DATA_PROXY_BASE: "https://fixture-" + hour + ".invalid" };
  globalThis.feedWeather = () => ({temp_c: 3,observed_at:stamp(0)});
  t.after(() => { process.env = original; delete globalThis.feedWeather; delete globalThis.feedAir; });
  const hits = [];
  t.mock.method(globalThis, "fetch", async input => {
    const path = new URL(input).pathname;
    if (path === "/airkorea") return Response.json({response:{body:{items:globalThis.feedAir?.()??[{pm10Value:"10",dataTime:new Date(Date.now()+9*3600000).toISOString().slice(0,16).replace("T"," ")}]}}});
    hits.push(path);
    return reply(path);
  });
  return { hits, clock: elapsed => { now = start + elapsed; } };
}

test("#191 정상 관측에서 정체와 돌발이 모두 0건일 수 있다. 지도와 상태 요청은 통신을 공유한다", async t => {
  const {hits} = fixture(t, 1, path => path === "/its/traffic" ? road() : events());
  const [directory, roads, active] = await Promise.all([
    snapshot(), traffic(request("traffic")).then(r => r.json()),
    incidents(request("its?only=events")).then(r => r.json()),
    ...Array.from({length: 12}, snapshot),
  ]);
  const {its_traffic: its, gbis_bus: bus} = directory;
  assert.equal(its.status, "active");
  assert.deepEqual(its.data.traffic_links, []);
  assert.deepEqual(its.data.incidents, []);
  assert.ok(its.data.traffic_available && its.data.incidents_available);
  assert.equal(its.data.fetched_at, roads.fetchedAt);
  assert.equal(its.data.incidents_fetched_at, active.events.fetched_at);
  assert.deepEqual(roads.roads, [{road:"경기대로",speed:50}]);
  assert.deepEqual([bus.connected, bus.status, bus.data], [true, "on_demand", undefined]);
  assert.deepEqual(hits.sort(), ["/its/events", "/its/traffic"]);
  assert.equal((await feeds(request("feeds?only=traffic"))).status, 400);
});

test("#191 교통 503·돌발 429는 0건이 아니다. 각자 대기하고 복구하며 GBIS를 조회하지 않는다", async t => {
  let recovered = false;
  const {hits,clock} = fixture(t, 2, path => {
    const speed = path === "/its/traffic";
    if (recovered) return speed ? road(0, 12) : events();
    return new Response("not-public", { status: speed ? 503 : 429,
      headers: { "Retry-After": speed ? new Date(Date.now()+180000).toUTCString() : "60" } });
  });
  const offline = (await snapshot()).its_traffic;
  assert.deepEqual([offline.connected,offline.status,offline.data], [true,"error",undefined]);
  assert.doesNotMatch(JSON.stringify(offline), /not-public|fixture-2|API_KEY/);
  const held = await traffic(request("traffic"));
  assert.equal(held.status,200);
  assert.deepEqual(await held.json(),{roads:[],fetchedAt:null,unavailable:true,stale:false,retryAt:Date.now()+180000});
  recovered = true;
  for (let ms=10000;ms<60000;ms+=10000) {
    clock(ms);
    assert.equal((await snapshot()).its_traffic.status,"error");
  }
  assert.equal(hits.length,2);
  clock(60000);
  const partial = (await snapshot()).its_traffic;
  assert.equal(partial.status, "partial");
  assert.equal(partial.data.traffic_available, false);
  assert.equal(partial.data.fetched_at, null);
  assert.equal(partial.data.incidents_available, true);
  assert.deepEqual(partial.data.incidents, []);
  clock(179999);
  assert.equal((await (await traffic(request("traffic"))).json()).unavailable,true);
  assert.equal(hits.filter(path=>path==="/its/traffic").length,1);
  clock(180000);
  const ok = (await snapshot()).its_traffic;
  assert.equal(ok.status,"active");
  assert.deepEqual(ok.data.traffic_links,[{road:"경기대로",speed:12}]);
  assert.equal(hits.filter(path=>path==="/its/traffic").length,2);
});

test("#191 실패한 갱신은 이전 관측의 시각을 바꾸지 않고 10분에 만료하며 유효한 돌발 0건은 통제를 해제한다",async t=>{
  const row={roadName:"경기대로",message:"통제",coordX:127.1,coordY:37.15};
  let phase=0;
  const {clock,hits}=fixture(t,3,path=>{
    if(path==="/its/events") {
      if(!phase)return events([row]);
      if(phase===1)throw new Error("offline");
      return events();
    }
    return !phase ? road(509000,16) : Response.json({items:[],fetchedAt:stamp(0),stale:true});
  });
  const first=(await snapshot()).its_traffic;
  phase=1;
  clock(60000);
  const fallback=(await snapshot()).its_traffic;
  assert.equal(fallback.status,"partial");
  assert.deepEqual(fallback.data,first.data);
  clock(90999);
  assert.equal((await snapshot()).its_traffic.data.traffic_available,true);
  clock(91000);
  const expired=(await snapshot()).its_traffic;
  assert.deepEqual(expired.data.traffic_links,[]);
  assert.equal(expired.data.fetched_at,null);
  assert.deepEqual(expired.data.incidents,[row]);
  assert.equal(hits.length,4);
  phase=2;
  clock(120000);
  const clear=(await snapshot()).its_traffic;
  assert.equal(clear.status,"partial");
  assert.equal(clear.data.incidents_available,true);
  assert.deepEqual(clear.data.incidents,[]);
});

test("#191 다른 피드를 기다리던 중 10분이 지난 돌발 목록은 응답에서 뺀다",async t=>{
  const {clock}=fixture(t,4,path=>path==="/its/traffic"?road():events([{message:"통제"}],599000));
  // Hold KMA until after the response timestamp on the independent ITS path.
  globalThis.feedWeather=async()=>{await new Promise(resolve=>setImmediate(resolve));clock(1000);return {temp_c:3,observed_at:stamp(0)};};
  const result=(await snapshot()).its_traffic;
  assert.equal(result.status,"partial");
  assert.ok(result.data.traffic_available);
  assert.equal(result.data.incidents_available,false);
  assert.equal(result.data.incidents_fetched_at,null);
  assert.deepEqual(result.data.incidents,[]);
});

test("#191 운영 중계 연결·키 미설정·명시적 버스 끄기를 구분하며 임의 정류장을 호출하지 않는다",async t=>{
  const {hits}=fixture(t,5,path=>path==="/its/traffic"?road():events());
  process.env={VERCEL:"1",VERCEL_ENV:"production"};
  const missing=await snapshot();
  for(const id of ["gbis_bus","its_traffic"])assert.deepEqual([missing[id].status,missing[id].connected],["needs_key",false]);
  assert.equal(hits.length,0);
  process.env.OSAN_RELAY_TOKEN="a".repeat(64);
  const connected=await snapshot();
  assert.equal(connected.gbis_bus.status,"on_demand");
  assert.equal(connected.its_traffic.status,"active");
  assert.doesNotMatch(JSON.stringify(connected),/a{64}|OSAN_RELAY_TOKEN|apiKey/);
  process.env.OSAN_LIVE_BUSES="0";
  const stopped=(await snapshot()).gbis_bus;
  assert.deepEqual([stopped.connected,stopped.status],[false,"disabled"]);
  assert.deepEqual(hits.sort(),["/its/events","/its/traffic"]);
});

test("도로 중계 429의 긴 대기는 한 시간씩 안내하되 서버는 제공처의 대기 전체를 지킨다",async t=>{
  const {hits,clock}=fixture(t,6,path=>{
    assert.equal(path,"/its/traffic");
    return hits.length===1 ? new Response("private-diagnostics",{status:429,headers:{"Retry-After":"7200"}}) : road();
  });
  const start=Date.now();
  const get=()=>traffic(request("traffic"));
  const empty={roads:[],fetchedAt:null,unavailable:true,stale:false};
  assert.deepEqual(await (await get()).json(),{...empty,retryAt:start+3600000});
  clock(3600000);
  assert.deepEqual(await (await get()).json(),{...empty,retryAt:start+7200000});
  clock(7195000);
  assert.match((await get()).headers.get("cache-control"),/s-maxage=4,/);
  clock(7199999);
  assert.equal((await get()).headers.get("cache-control"),"no-store");
  assert.equal(hits.length,1);
  clock(7200000);
  const fresh=await (await get()).json();
  assert.equal(fresh.unavailable,false);
  assert.ok(!("retryAt" in fresh));
  assert.equal(hits.length,2);
});

test("이전 도로 관측이 살아 있으면 재시도 시각을 노출하지 않고 원 시각 10분에 비운다",async t=>{
  const {hits,clock}=fixture(t,7,()=>hits.length===1 ? road(509000) :
    new Response(null,{status:503,headers:{"Retry-After":"900"}}));
  const read=async()=> (await traffic(request("traffic"))).json();
  const start=Date.now();
  const first=await read();
  assert.equal(first.unavailable,false);
  for(const elapsed of [60000,90999]){
    clock(elapsed);
    assert.deepEqual(await read(),first);
  }
  clock(91000);
  assert.deepEqual(await read(),{roads:[],fetchedAt:null,unavailable:true,stale:false,retryAt:start+960000});
  assert.equal(hits.length,2);
});

test("잘못된 대기 헤더·오류 본문·기타 응답으로 도로 재시도 기한을 만들지 않는다",async t=>{
  let response;
  const {clock}=fixture(t,8,()=>response);
  const body=JSON.stringify({error:"not-public",retryAt:Date.now()+800000,items:[],refresh:{monthlyCap:111}});
  for(const [i,[status,value]] of [[503,"nonsense"],[503,"0"],[503,"-5"],[503,"9007199254740992"],
    [429,new Date(Date.now()-1000).toUTCString()],[401,"900"],[200,"900"],[503,null],[503,"Jan 2030"]].entries()){
    clock(i*60000);
    response=new Response(body,{status,headers:value===null ? {} : {"Retry-After":value}});
    assert.deepEqual(await (await traffic(request("traffic"))).json(),{roads:[],fetchedAt:null,unavailable:true,stale:false});
  }
});


test("기관별 요청을 동시에 시작하고 같은 시각의 30개 화면을 한 번씩만 읽는다", async t=>{
  let release;
  const gate = new Promise(resolve=>{release=resolve});
  const {hits} = fixture(t,12,async path=>{await gate;return path==="/its/traffic"?road():events()});
  let weather=0, air=0;
  globalThis.feedWeather=async()=>{weather++;await gate;return {temp_c:2,observed_at:stamp(0)}};
  globalThis.feedAir=()=>{air++;return [{dataTime:"2027-01-02 21:00",pm25Value:"0"}]};
  const all=Promise.all(Array.from({length:30},snapshot));
  await new Promise(resolve=>setImmediate(resolve));
  try {
    assert.deepEqual([weather,air],[1,1]);
    assert.deepEqual(hits.sort(),["/its/events","/its/traffic"]);
  } finally { release(); }
  for (const item of await all) {
    assert.deepEqual(Object.keys(item),["gbis_bus","its_traffic","kma_weather","airkorea","hrfco_water"]);
    assert.equal(item.airkorea.data.latest.pm25Value,"0");
    assert.equal(item.kma_weather.status,"active");
  }
});

test("캐시에도 오산동 실측 3시간, 기상청 2시간을 넘기지 않고 잘못된 측정값과 미래 자료를 거른다",async t=>{
  const {clock}=fixture(t,13,path=>path==="/its/traffic"?road():events());
  let air=0;
  const when=stamp(2*3600_000-1000);
  globalThis.feedWeather=()=>({observed_at:when});
  globalThis.feedAir=()=>{air++;return [
    {dataTime:"2027-02-30 20:00",pm10Value:"4"},
    {dataTime:"2027-01-02 22:01",pm10Value:5},
    {dataTime:"2027-01-02 22:00",pm10Value:"점검중",pm25Value:"-1"},
    {dataTime:"2027-01-02 21:00",pm10Value:"44",stationName:"다른 동"},
    {dataTime:"2027-01-02 18:00",pm10Value:"20"},
    {dataTime:"2027-01-02 19:01",pm10Value:0,pm25Value:"결측"}
  ]};
  const ready=await snapshot();
  assert.equal(ready.kma_weather.status,"active");
  assert.deepEqual(ready.airkorea.data.latest,{dataTime:"2027-01-02 19:01",pm10Value:0,pm25Value:null});
  clock(1000);
  assert.equal((await snapshot()).kma_weather.data,undefined);
  clock(60_000);
  const old=(await snapshot()).airkorea;
  assert.deepEqual([old.status,old.data,air],["error",undefined,1]);
});

test("한국 자정 전후의 시간 표기를 검증하며 전날 실황의 은퇴 시각은 0시 40분이다",async t=>{
  const {clock}=fixture(t,15,path=>path==="/its/traffic"?road():events());
  globalThis.feedWeather=()=>({observed_at:"2027-01-02T23:00:00+09:00"});
  globalThis.feedAir=()=>[{dataTime:"2027-01-02 24:01",pm10Value:"12"},{dataTime:"2027-01-02 24:00",pm10Value:"0"}];
  clock(2399999);
  const before=await snapshot();
  assert.equal(before.airkorea.data.data_time,"2027-01-02 24:00");
  assert.equal(before.kma_weather.status,"active");
  clock(2400000);
  assert.equal((await snapshot()).kma_weather.status,"error");
});
