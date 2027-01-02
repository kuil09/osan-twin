// node --experimental-strip-types --test scripts/check-live-refresh.test.mjs
import assert from "node:assert/strict";
import { test, after } from "node:test";
import { registerHooks } from "node:module";
import { nearbyDelay, pollNearby } from "../src/lib/live/poll-nearby.ts";
import { pollJson } from "../src/lib/live/client-cache.ts";


after(() => {
  delete globalThis.window;
  delete globalThis.document;
});
let snapshot;
registerHooks({
  resolve(id, ctx, next) {
    if (id === "@/lib/live/its" && ctx.parentURL?.endsWith("/api/traffic/route.ts")) {
      const source = "export const getItsTraffic=async()=>globalThis.roadFixture(),roadAverages=rows=>rows,trafficRetryAt=()=>undefined";
      return {url:"data:text/javascript,"+encodeURIComponent(source),shortCircuit:true};
    }
    if (id === "@/lib/live/traffic-time") return next(new URL("../src/lib/live/traffic-time.ts", import.meta.url).href, ctx);
    const mocks = {
      "next/server": "export const NextResponse=Response",
      "@/lib/data": "export const readDataJson=()=>{throw Error()}",
      "@/lib/live/cache": "export const cached=()=>{throw Error()}",
      "@/lib/live/its": "export const getItsTraffic=()=>{throw Error()},slowRoads=()=>[],getItsEvents=async()=>globalThis.itsFixture()",
    };
    if (mocks[id]) return { url: "data:text/javascript," + encodeURIComponent(mocks[id]), shortCircuit: true };
    return next(id, ctx);
  },
});
const { isTrafficFresh } = await import("../src/lib/map/traffic-lines.ts");
const { watchObservation } = await import("../src/lib/live/watch-observation.ts");
const { GET } = await import("../src/app/api/its/route.ts");
const flush = () => new Promise(resolve => setImmediate(resolve));
const morning = Date.parse("2026-12-31T09:00:00+09:00");
const home = { lat:37.1562238, lon:127.0654768 };
function browser(t, fetch) {
  const original = globalThis.fetch;
  t.mock.timers.enable({ apis: ["Date", "setTimeout"], now: morning });
  globalThis.window = globalThis;
  globalThis.document = Object.assign(new EventTarget(), { hidden:false, visibilityState:"visible" });
  globalThis.fetch = fetch;
  t.after(() => {
    globalThis.fetch = original;
  });
  return (hidden = false) => {
    document.hidden = hidden;
    document.visibilityState = hidden ? "hidden" : "visible";
    document.dispatchEvent(new Event("visibilitychange"));
  };
}

test("#44 집 주변 POST는 대기 중인 응답과 탭 복귀를 합치며 숨긴 동안 요청하지 않는다", async t => {
  const requests = [], received = [];
  const visibility = browser(t, (url, init) => new Promise(resolve => requests.push({url,init,resolve})));
  const stop = pollNearby(home, v => received.push(v));
  t.after(stop);
  const {url, init} = requests[0];
  assert.equal(url, "/api/nearby");
  assert.equal(init.method, "POST");
  assert.equal(init.credentials, "omit");
  assert.equal(init.referrerPolicy, "no-referrer");
  assert.equal(init.cache, "no-store");
  assert.equal(init.body.get("lat"), String(home.lat));
  requests[0].resolve(Response.json(1));
  await flush();
  visibility();
  t.mock.timers.tick(599_999);
  assert.equal(requests.length,1);
  t.mock.timers.tick(1);
  visibility(true);
  visibility();
  assert.equal(requests.length, 2);
  requests[1].resolve(Response.json(2));
  await flush();
  visibility(true);
  t.mock.timers.tick(600_000);
  assert.equal(requests.length, 2);
  visibility();
  assert.equal(requests.length, 3);
  stop();
  assert.equal(requests[2].init.signal.aborted, true);
  requests[2].resolve(Response.json(3));
  await flush();
  assert.deepEqual(received, [1,2]);
});

test("#44 등록 핀의 280ms 대기와 위치 교체, 오류 후 다음 주기 복구", async t => {
  let calls = 0;
  const received = [];
  const visibility = browser(t, async () => {
    if (++calls === 1) throw Error("offline");
    return Response.json(calls);
  });
  const cancel = pollNearby(home, v => received.push(v), 280);
  visibility();
  t.mock.timers.tick(279);
  cancel();
  const stop = pollNearby({...home,lat:37.15}, v => received.push(v), 280);
  t.after(stop);
  assert.equal(calls, 0);
  t.mock.timers.tick(280);
  await flush();
  t.mock.timers.tick(60_000);
  await flush();
  assert.deepEqual(received, [2]);
});

test("#45 돌발 API는 해제와 장애를 구분하고 교통 API를 추가 호출하지 않는다", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: morning });
  globalThis.itsFixture = () => snapshot;
  t.after(() => {delete globalThis.itsFixture;});
  const query = async () => (await (await GET(new Request("https://example.org/api/its?only=events"))).json()).events;
  snapshot = { fetchedAt:new Date(morning).toISOString(),items:[{coordY:home.lat,coordX:home.lon,message:"모의통제"}] };
  assert.equal((await query()).items[0].message, "모의통제");
  snapshot = {...snapshot,items:[]};
  assert.deepEqual((await query()).items, []);
  snapshot = {...snapshot,unavailable:true};
  assert.equal(await query(), null);
});

test("#45 돌발은 3분간 재사용, 숨김 중 정지, 복귀 후 해제 반영", async t => {
  let calls = 0;
  const rows = [];
  const visibility = browser(t, async () => Response.json({events:{items:++calls === 1 ? ["통제"] : []}}));
  const subscribe = () => pollJson("/api/its?only=events", 180_000, v => rows.push(v.events.items));
  const close = subscribe();
  await flush();
  close();
  const stop = subscribe();
  t.after(stop);
  await flush();
  visibility(true);
  t.mock.timers.tick(7200_000);
  assert.equal(calls, 1);
  visibility();
  visibility();
  await flush();
  assert.deepEqual(rows, [["통제"],["통제"],[]]);
});

test("교통 피드는 짧은 탭 복귀 시 재사용하며 관측 유효시각에 색선과 범례를 함께 갱신한다", async t => {
  const stamp = new Date(morning - 599_000).toISOString();
  const data = {roads:[{road:"경기대로",speed:20}],fetchedAt:stamp,stale:false,unavailable:false};
  let calls = 0, expired = 0;
  const visibility = browser(t, async () => { calls++; return Response.json(data); });
  const stop = pollJson("/api/traffic", 180_000, () => {});
  t.after(stop);
  await flush();
  const clear = watchObservation(stamp,false, () => expired++);
  t.after(clear);
  visibility(true);
  visibility();
  t.mock.timers.tick(999);
  assert.equal(expired,0);
  assert.equal(isTrafficFresh(data),true);
  t.mock.timers.tick(1);
  visibility();
  assert.equal(expired,1);
  assert.equal(isTrafficFresh(data),false);
  assert.equal(calls,1);
  t.mock.timers.tick(179_000);
  await flush();
  assert.equal(calls,2);
});

test("#49 실패한 최초 요청은 즉시 재시도하고 마지막 정상 시각과 같은 위치만 이어받는다", async t => {
  const calls=[], received=[], errors=[];
  const visibility=browser(t,(_,init)=>new Promise(resolve=>calls.push({init,resolve})));
  const stop=pollNearby(home,data=>received.push(data),0,(retry,last)=>errors.push({retry,last}));
  t.after(stop);
  calls[0].resolve(new Response("",{status:503}));await flush();
  assert.equal(errors[0].last,null);
  errors[0].retry();errors[0].retry();
  assert.equal(calls.length,2);
  calls[1].resolve(Response.json("fresh"));await flush();
  errors[0].retry();
  assert.equal(calls.length,2);
  t.mock.timers.tick(600_000);
  calls[2].resolve(new Response("{broken"));await flush();
  assert.deepEqual(received,["fresh"]);
  assert.equal(errors[1].last,new Date(morning).toISOString());
  visibility(true);
  t.mock.timers.tick(120_000);
  assert.equal(calls.length,3);
  visibility();assert.equal(calls.length,4);
  stop();
  errors[1].retry();assert.equal(calls.length,4);
});

test("#49 재시도 실패가 이어지면 10초, 30초, 1분 간격으로 늦춘다", async t=>{
  let calls=0;
  browser(t,async()=>{calls++;throw Error("offline")});
  const stop=pollNearby(home,()=>assert.fail("offline"));
  t.after(stop);
  await flush();
  for(const [delay,previous] of [[10000,1],[30000,2],[60000,3],[60000,4]]){
    t.mock.timers.tick(delay-1);await flush();assert.equal(calls,previous);
    t.mock.timers.tick(1);await flush();assert.equal(calls,previous+1);
  }
});

test("#138 부분 응답은 1분 뒤 합쳐서 다시 읽고 완전한 응답은 30분 유지한다",async t=>{
  let calls=0;
  const rows=[];
  const visibility=browser(t,async()=>Response.json({partial:++calls===1,number:calls}));
  const start=()=>pollJson("/api/local-posts",1800_000,v=>rows.push(v.number),60_000,v=>v.partial);
  const initial=start();
  await flush();
  t.mock.timers.tick(30_000);
  initial();
  const stop=start(), mirror=start();
  t.after(stop);t.after(mirror);
  await flush();
  assert.equal(calls,1);
  t.mock.timers.tick(29_999);
  assert.equal(calls,1);
  t.mock.timers.tick(1);await flush();
  assert.equal(calls,2);
  assert.deepEqual(rows,[1,1,1,2,2]);
  t.mock.timers.tick(1799_999);
  assert.equal(calls,2);
  visibility(true);t.mock.timers.tick(120_000);
  assert.equal(calls,2);
  visibility();await flush();
  assert.equal(calls,3);
});
const {trafficCache,itsExpiresAt,TRAFFIC_RECHECK_LIMIT,trafficPollBy}=await import("../src/lib/live/traffic-time.ts");

test("#144 돌발 응답은 유효기간을 넘겨 CDN에 남지 않고 해제와 만료를 구분한다",async t=>{
  t.mock.timers.enable({apis:["Date"],now:morning});
  globalThis.itsFixture=()=>snapshot;
  t.after(()=>{delete globalThis.itsFixture});
  const load=async(query="only=events")=>{
    const response=await GET(new Request("https://example.org/api/its?"+query));
    return [response.headers.get("cache-control"),(await response.json()).events];
  };
  const shared=ttl=>"public, max-age=0, s-maxage="+ttl+", must-revalidate";
  const stamp=age=>new Date(morning-age).toISOString();
  snapshot={items:[],fetchedAt:stamp(500_000)};
  assert.equal((await load())[0],shared(60));
  assert.equal((await load("only=events&dong=세마동"))[0],"no-store");
  for (const query of ["only=events&dong=demo","only=events&test=retry","only=events&only=events"]) {
    const res=await GET(new Request("https://example.org/api/its?"+query));
    assert.equal(res.status,400);
    assert.equal(res.headers.get("cache-control"),"no-store");
  }
  assert.equal(trafficCache([stamp(500_000),stamp(595_500)])["Cache-Control"],shared(3));
  snapshot={items:[],fetchedAt:stamp(595_500)};
  const [headers,clear]=await load();
  assert.equal(headers,shared(3));
  assert.deepEqual(clear.items,[]);
  t.mock.timers.tick(2_501);
  assert.equal((await load())[0],"no-store");
  t.mock.timers.tick(1_999);
  assert.equal((await load())[1],null);
  snapshot={items:[],fetchedAt:stamp(-4_500),stale:true};
  assert.equal((await load())[1],null);
});

test("#144 10분 만료 30초 전 재조회는 도중 재진입·동시 구독에도 한 번만 수행한다",async t=>{
  const times=[],values=[];
  const stamp=new Date(morning-480_000).toISOString();
  const visible=browser(t,async()=>{
    times.push(Date.now()-morning);
    return Response.json({fetchedAt:times.length===1 ? stamp : new Date().toISOString(),
      roads:[{road:"경기대로",speed:20}],stale:false,unavailable:false,retryAt:morning+3600000});
  });
  const start=()=>pollJson("/api/traffic?test=early",TRAFFIC_RECHECK_LIMIT,
    feed=>values.push(feed.fetchedAt),60_000,undefined,trafficPollBy);
  const stop=start();
  await flush();
  t.mock.timers.tick(50_000);
  stop();
  t.after(start());
  t.after(start());
  await flush();
  t.mock.timers.tick(39_999);
  visible();
  assert.deepEqual(times,[0]);
  t.mock.timers.tick(1);
  visible();visible();
  await flush();
  assert.deepEqual(times,[0,90_000]);
  assert.deepEqual(values.slice(0,3),[stamp,stamp,stamp]);
  assert.equal(values.length,5);
  assert.ok(values[3]===values[4] && values[3]!==stamp);
  t.mock.timers.tick(179_999);
  assert.equal(times.length,2);
  t.mock.timers.tick(1);
  await flush();
  assert.deepEqual(times,[0,90_000,270_000]);
});

test("#144 만료 직전·기한 경과·응답 오류·빈 돌발 시각으로 즉시 재시도하지 않는다",async t=>{
  const times=[],received=[];
  const visible=browser(t,async()=>{
    times.push(Date.now()-morning);
    switch(times.length) {
      case 1:return Response.json({events:{fetched_at:new Date(morning-599_000).toISOString()}});
      case 2:return new Response(null,{status:503});
      case 3:return Response.json({events:null});
      case 4:return Response.json({events:{fetched_at:new Date(morning-600_000).toISOString()}});
      default:return Response.json({events:{fetched_at:new Date().toISOString()}});
    }
  });
  const stop=pollJson("/api/its?only=events&test=retry",180_000,v=>received.push(v),60_000,
    data=>!data.events,data=>itsExpiresAt(data.events?.fetched_at)-30_000);
  t.after(stop);
  await flush();
  for(let i=1;i<=4;i++){
    t.mock.timers.tick(59_999);
    visible();visible();
    await flush();
    assert.equal(times.length,i);
    t.mock.timers.tick(1);
    await flush();
    assert.equal(times.length,i+1);
  }
  assert.equal(received[1],null);
  assert.deepEqual(received[2],{events:null});
  assert.deepEqual(times,[0,60_000,120_000,180_000,240_000]);
  visible(true);
  t.mock.timers.tick(600_000);
  assert.equal(times.length,5);
  visible();visible();
  await flush();
  assert.equal(times.length,6);
});

test("#144 중계 ISO 시각도 달력상 없는 날이나 24시를 다음 날 관측으로 인정하지 않는다",async t=>{
  const now=Date.parse("2027-03-01T00:02:00+09:00");
  t.mock.timers.enable({apis:["Date"],now});
  globalThis.itsFixture=()=>snapshot;
  t.after(()=>{delete globalThis.itsFixture});
  const read=()=>GET(new Request("https://example.org/api/its?only=events"));
  for(const bad of ["2027-02-29T00:00:00+09:00","2027-02-28T24:00:00+09:00",
    "2027-03-01T00:02:00.001+09:00","2027-03-01T00:00:00",null]){
    snapshot={fetchedAt:bad,items:[]};
    assert.equal(itsExpiresAt(bad),0,String(bad));
    assert.equal(trafficCache([bad])["Cache-Control"],"no-store");
    assert.equal((await (await read()).json()).events,null);
  }
  for(const stamp of ["2027-03-01T00:00:00+09:00","2027-02-28T15:00:00.000Z","2027-02-28T10:00:00-05:00"]){
    snapshot={fetchedAt:stamp,items:[]};
    assert.equal(itsExpiresAt(stamp),now+480_000);
    assert.equal((await (await read()).json()).events.fetched_at,stamp);
  }
  const leap="2028-02-29T00:00:00+09:00";
  assert.equal(itsExpiresAt(leap,Date.parse(leap)),Date.parse(leap)+600_000);
});

test("#144 도로 API는 관측이 2초 남은 구간에서 CDN 1초만 허용한다",async t=>{
  const {GET:traffic}=await import("../src/app/api/traffic/route.ts");
  t.mock.timers.enable({apis:["Date"],now:morning});
  const fetchedAt=new Date(morning-598_000).toISOString();
  const items=[{road:"경기대로",speed:36}];
  globalThis.roadFixture=()=>({fetchedAt,items,stale:false});
  t.after(()=>{delete globalThis.roadFixture});
  const read=()=>traffic(new Request("https://example.org/api/traffic"));
  const response=await read();
  assert.equal(response.headers.get("cache-control"),"public, max-age=0, s-maxage=1, must-revalidate");
  assert.deepEqual(await response.json(),{roads:items,fetchedAt,unavailable:false,stale:false});
  t.mock.timers.tick(1);
  assert.equal((await read()).headers.get("cache-control"),"no-store");
});

test("주변 목록 10분 재사용 중에도 자정에는 당일 자료를 다시 읽는다", () => {
  const at=Date.parse("2027-01-01T23:59:55+09:00");
  assert.equal(nearbyDelay(at,at-20_000),5_000);
  assert.equal(nearbyDelay(at+5_000,at),0);
  assert.equal(nearbyDelay(morning,morning+1),0);
  assert.equal(nearbyDelay(morning,morning-80_000),520_000);
});

test("주변 요청 제한 대기 시간은 직접 재시도와 탭 복귀에도 유지한다", async t => {
  let calls = 0, retry, received;
  const visibility = browser(t, async () => ++calls === 1
    ? new Response(null,{status:429,headers:{"Retry-After":"90"}})
    : Response.json({ok:true}));
  const stop = pollNearby(home, data => { received = data; }, 0, action => { retry = action; });
  await flush();
  retry();
  visibility(true);
  t.mock.timers.tick(89_999);
  visibility();
  retry();
  await flush();
  assert.equal(calls,1);
  t.mock.timers.tick(1);
  await flush();
  assert.equal(calls,2);
  assert.equal(received.ok,true);
  stop();
});

test("빈 도로 응답은 중계 재확인 시각에 한 번만 읽고 숨김·복귀 후 정상 주기로 돌아간다",async t=>{
  const times=[];
  const empty={roads:[],fetchedAt:null,unavailable:true,stale:false};
  const visible=browser(t,async()=>{
    times.push(Date.now()-morning);
    if(times.length===1)return Response.json({...empty,retryAt:morning+2800000});
    if(times.length===2)return Response.json({...empty,retryAt:"not-a-date"});
    return Response.json({roads:[{road:"경기대로",speed:15}],unavailable:false,stale:false,fetchedAt:new Date().toISOString()});
  });
  const start=()=>pollJson("/api/traffic?test=hold",TRAFFIC_RECHECK_LIMIT,
    ()=>{},60000,undefined,trafficPollBy);
  const stop=start();
  await flush();
  t.mock.timers.tick(61000);
  stop();
  t.after(start());
  t.after(start());
  await flush();
  visible(true);
  t.mock.timers.tick(2700000);
  visible();visible();
  await flush();
  t.mock.timers.tick(38999);
  assert.deepEqual(times,[0]);
  visible(true);
  t.mock.timers.tick(1001);
  assert.deepEqual(times,[0]);
  visible();visible();
  await flush();
  assert.deepEqual(times,[0,2801000]);
  t.mock.timers.tick(59999);
  assert.equal(times.length,2);
  t.mock.timers.tick(1);
  await flush();
  t.mock.timers.tick(180000);
  assert.deepEqual(times,[0,2801000,2861000,3041000]);
  assert.equal(trafficPollBy({...empty,retryAt:morning+86400000},morning),morning+3600000);
  for(const retryAt of [0,-1,morning-1,"12345678",Infinity,1e23])
    assert.equal(trafficPollBy({...empty,retryAt},morning),morning);
});
