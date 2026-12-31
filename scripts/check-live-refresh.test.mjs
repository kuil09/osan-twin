// node --experimental-strip-types --test scripts/check-live-refresh.test.mjs
import assert from "node:assert/strict";
import { test, after } from "node:test";
import { registerHooks } from "node:module";
import { pollNearby } from "../src/lib/live/poll-nearby.ts";
import { pollJson } from "../src/lib/live/client-cache.ts";


after(() => {
  delete globalThis.window;
  delete globalThis.document;
});
let snapshot;
registerHooks({
  resolve(id, ctx, next) {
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
  t.mock.timers.tick(61_000);
  visibility(true);
  visibility();
  assert.equal(requests.length, 2);
  requests[1].resolve(Response.json(2));
  await flush();
  visibility(true);
  t.mock.timers.tick(120_000);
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
  t.mock.timers.tick(60_000);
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
