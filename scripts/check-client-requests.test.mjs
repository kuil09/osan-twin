// node --experimental-strip-types --test scripts/check-client-requests.test.mjs
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { cachedJson, invalidateJson, pollJson } from "../src/lib/live/client-cache.ts";

registerHooks({
  resolve(id, ctx, next) {
    if (ctx.parentURL?.endsWith("/live/use-arrivals.ts")) {
      if (id === "react") return { shortCircuit: true, url: "data:text/javascript," + encodeURIComponent(
        "export const useState=(v)=>globalThis.hooks.state(v),useEffect=(f)=>globalThis.hooks.effect(f)") };
      if (id.startsWith(".")) return next(new URL(id + ".ts", ctx.parentURL).href, ctx);
    }
    if (id === "./korean-holidays.json") return {
      url: new URL(id, ctx.parentURL).href, shortCircuit: true, importAttributes: {type:"json"},
    };
    return next(id, ctx);
  },
});
const { useArrivals } = await import("../src/lib/live/use-arrivals.ts");
const flush = () => new Promise(resolve => setImmediate(resolve));
const morning = Date.parse("2027-01-02T08:00:00+09:00");
const stamp = ms => new Date(Date.now() + ms).toISOString();
const live = (id, fields = {}) => Response.json({
  station_id: id, status: "ok", checked_at: stamp(0), arrivals: [{route: "53"}], ...fields,
});
after(() => {
  delete globalThis.window;
  delete globalThis.document;
  delete globalThis.hooks;
});
function browser(t, request, now = morning) {
  t.mock.timers.enable({apis:["Date", "setTimeout"], now});
  t.mock.method(globalThis, "fetch", request);
  globalThis.window = globalThis;
  globalThis.document = Object.assign(new EventTarget(), {hidden:false, visibilityState:"visible"});
  return (hidden = false) => {
    document.hidden = hidden;
    document.visibilityState = hidden ? "hidden" : "visible";
    document.dispatchEvent(new Event("visibilitychange"));
  };
}

// Run the real hook's subscriptions. Keep separate state for each subscriber
// and inspect the public return value without mounting a browser or React DOM.
function mount(t, id, details = false) {
  const state = [], cleanup = [];
  let initial = true;
  function ArrivalSubscriber(station = id) {
    let index = 0;
    globalThis.hooks = {
      state() {
        const i = index++;
        return [state[i], next => { state[i] = typeof next === "function" ? next(state[i]) : next; }];
      },
      effect(start) { if (initial) cleanup.push(start()); },
    };
    const result = useArrivals(station, details);
    initial = false;
    return result;
  }
  ArrivalSubscriber();
  const stop = () => cleanup.splice(0).forEach(f => f?.());
  t.after(stop);
  return { read: ArrivalSubscriber, stop };
}

test("일자리 부분 응답은 구독 종료 후에도 갱신 시각을 지키고 직접 재시도만 새 요청에 합류한다", async t => {
  const pending = [], rows = [];
  const url = "/api/jobs";
  browser(t, () => new Promise(resolve => pending.push(resolve)));
  const start = () => pollJson(url, 1800_000, value => rows.push(value), 300_000, data => data.partial);
  const stop = start();
  stop();
  pending[0](Response.json({partial:true, items:[1]}));
  await flush();
  const second = start();
  await flush();
  assert.deepEqual(rows, [{partial:true, items:[1]}]);
  t.mock.timers.tick(299_999);
  assert.equal(pending.length, 1);
  t.mock.timers.tick(1);
  assert.equal(pending.length, 2);
  pending[1](Response.json({partial:true, items:[2]}));
  await flush();
  second();
  invalidateJson(url);
  t.after(start());
  invalidateJson(url);
  t.after(start());
  assert.equal(pending.length, 3);
  pending[2](Response.json({partial:false, items:[3]}));
  await flush();
  assert.deepEqual(rows.slice(-2).map(r => r.items), [[3], [3]]);
});

test("503 실패는 즉시 전달하고 자동 중복을 막되 직접 재시도는 진행된다", async t => {
  const url = "/api/client-error", rows = [];
  let calls = 0;
  const visible = browser(t, async () => ++calls === 1 ? new Response(null, {status:503}) : Response.json({ok:true}));
  const start = () => pollJson(url, 300_000, data => rows.push(data), 60_000);
  const first = start();
  await flush();
  first();
  const second = start();
  await flush();
  visible(true);
  visible();
  await flush();
  assert.deepEqual(rows, [null, null]);
  assert.equal(calls, 1);
  second();
  invalidateJson(url);
  t.after(start());
  await flush();
  assert.equal(calls, 2);
  assert.deepEqual(rows.at(-1), {ok:true});
});

test("429와 503의 Retry-After는 초·HTTP 날짜를 따르고 숨긴 동안 재시도하지 않는다", async t => {
  const url = "/api/client-blocked", calls = [], rows = [];
  const visible = browser(t, async () => {
    calls.push(Date.now()-morning);
    if (calls.length === 1) return new Response(null, {status:429, headers:{"Retry-After":"90"}});
    if (calls.length === 2) return new Response(null, {status:503, headers:{"Retry-After":new Date(Date.now()+65_000).toUTCString()}});
    return Response.json({ok:true});
  });
  const start = () => pollJson(url, 300_000, data => rows.push(data), 60_000);
  const first = start();
  await flush();
  first();
  invalidateJson(url);
  t.after(start());
  await flush();
  assert.deepEqual(rows, [null,null]);
  t.mock.timers.tick(89_999);
  assert.deepEqual(calls, [0]);
  t.mock.timers.tick(1);
  await flush();
  visible(true);
  t.mock.timers.tick(70_000);
  assert.deepEqual(calls, [0,90_000]);
  visible(); visible();
  await flush();
  assert.deepEqual(calls, [0,90_000,160_000]);
  assert.deepEqual(rows.at(-1), {ok:true});
});

test("같은 정류장 재구독·다른 화면·숨김 중 진행 요청을 합치고 집에서는 예측 분이 바뀔 때 갱신한다", async t => {
  const pending = [], id = "230001100";
  const visible = browser(t, (url, options) => new Promise(resolve => pending.push({url, options, resolve})));
  const old = mount(t,id);
  old.stop();
  const current = mount(t,id), other = mount(t,id);
  visible(true); visible();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].url, "/api/arrivals?stationId=" + id);
  assert.equal(pending[0].options.cache, "no-store");
  pending[0].resolve(live(id));
  await flush();
  assert.equal(current.read().arrivals.length, 1);
  assert.equal(other.read().arrivals.length, 1);
  assert.equal(old.read().arrivals.length, 0);
  assert.equal(current.read("230001101").arrivals.length, 0);
  current.stop();
  other.stop();
  t.mock.timers.tick(59_999);
  const reopened = mount(t,id);
  await flush();
  assert.equal(reopened.read().arrivals.length, 1);
  assert.equal(pending.length, 1);
  t.mock.timers.tick(1);
  assert.equal(pending.length, 2);
  visible(true);
  pending[1].resolve(live(id));
  await flush();
  t.mock.timers.tick(120_000);
  visible();
  assert.equal(reopened.read().arrivals.length, 0);
  assert.equal(pending.length, 3);
  pending[2].resolve(live(id, {checked_at:stamp(-120_000)}));
  await flush();
  assert.equal(reopened.read().arrivalStatus, "stale");
  assert.deepEqual(reopened.read().arrivals, []);
});

test("공급자 만료와 정류장별 제한을 지키고 잘못된 정류장을 표시하지 않는다", async t => {
  const calls = [], id = "230001102";
  const visible = browser(t, async url => {
    if (url.includes("&only=")) return new Response(null,{status:503});
    calls.push(Date.now()-morning);
    if (calls.length === 1) return live(id, {refresh_at:stamp(8_000)});
    if (calls.length === 2) return live(id, {status:"limited",refresh_at:stamp(180_000)});
    return live("0000000");
  });
  const first = mount(t,id);
  await flush();
  t.mock.timers.tick(8_000);
  await flush();
  assert.equal(first.read().arrivalStatus, "limited");
  assert.deepEqual(first.read().arrivals, []);
  first.stop();
  const second = mount(t,id);
  visible(true); visible();
  await flush();
  t.mock.timers.tick(179_999);
  assert.deepEqual(calls, [0,8_000]);
  t.mock.timers.tick(1);
  await flush();
  assert.deepEqual(calls, [0,8_000,188_000]);
  assert.equal(second.read().arrivalStatus, "unavailable");
  assert.deepEqual(second.read().arrivals, []);
});

test("정류장 오류·느린 응답·시간표 탭은 날짜별 시간표 한 요청만 공유한다", async t => {
  const pending = [], id = "230001103", times = [];
  const visible = browser(t, async url => {
    if (!url.includes("&only=")) return new Promise(resolve => pending.push(resolve));
    times.push(url);
    return live(id,{routes:[{name:"53"}], schedule_date:"2027-01-02"});
  });
  visible(true);
  const a = mount(t,id,true), b = mount(t,id);
  assert.equal(pending.length+times.length, 0);
  visible();
  t.mock.timers.tick(1500);
  await flush();
  assert.equal(a.read().routes.length, 1);
  assert.equal(b.read().routes.length, 1);
  pending[0](new Response(null,{status:429,headers:{"Retry-After":"75"}}));
  await flush();
  assert.equal(b.read().arrivalStatus, "unavailable");
  assert.equal(b.read().routes.length, 1);
  b.stop();
  const c = mount(t,id);
  await flush();
  assert.equal(c.read().routes.length, 1);
  visible(true); visible();
  await flush();
  t.mock.timers.tick(74_999);
  assert.equal(pending.length, 1);
  t.mock.timers.tick(1);
  assert.equal(pending.length, 2);
  pending[1](new Response(null,{status:503}));
  await flush();
  mount(t,id);
  await flush();
  assert.equal(pending.length, 2);
  assert.deepEqual(times, ["/api/arrivals?stationId=" + id + "&only=timetable&day=2027-01-02"]);
});

test("완료 전 Promise를 직접 공유하고 자동 오류 보관은 30초 뒤 해제한다", async t => {
  let count = 0;
  const url = "/api/client-auto";
  browser(t, async () => ++count === 1 ? new Response(null, {status:503}) : Response.json({ok:true}));
  const first = cachedJson(url, 300_000);
  assert.equal(cachedJson(url, 300_000), first);
  await assert.rejects(first);
  t.mock.timers.tick(29_999);
  assert.equal(cachedJson(url, 300_000), first);
  t.mock.timers.tick(1);
  assert.deepEqual(await cachedJson(url, 300_000), {ok:true});
  assert.equal(count, 2);
});

test("서울 자정에 전날 시간표는 즉시 제외하고 새 날짜만 한 번 불러온다", async t => {
  const calls = [], id = "230001104";
  const visible = browser(t, async url => {
    calls.push(url);
    const day = url.split("&day=")[1] ?? "2027-01-02";
    return live(id,{status:"limited",refresh_at:stamp(180_000),schedule_date:day,routes:[{name:day}]});
  }, Date.parse("2027-01-02T23:59:59+09:00"));
  const first = mount(t,id,true);
  await flush();
  assert.equal(first.read().scheduleDate, "2027-01-02");
  visible(true);
  t.mock.timers.tick(1000);
  assert.deepEqual(first.read().routes, []);
  visible();
  const second = mount(t,id,true);
  await flush();
  assert.equal(second.read().scheduleDate, "2027-01-03");
  assert.equal(first.read().scheduleDate, "2027-01-03");
  assert.deepEqual(calls, [
    "/api/arrivals?stationId=" + id + "&only=timetable&day=2027-01-02",
    "/api/arrivals?stationId=" + id,
    "/api/arrivals?stationId=" + id + "&only=timetable&day=2027-01-03",
  ]);
});

test("느린 갱신 중 이전 예측은 120초에서 만료되고 12초 제한을 구독자가 공유한다", async t => {
  const id = "230001105", requests = [];
  browser(t, (url,init) => {
    if (url.includes("&only=")) return Promise.resolve(new Response(null,{status:503}));
    requests.push(init.signal);
    if (requests.length === 1) return Promise.resolve(live(id,{checked_at:stamp(-118_000)}));
    return new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("timeout"))));
  });
  const first = mount(t,id);
  await flush();
  assert.equal(first.read().arrivals.length, 1);
  t.mock.timers.tick(2_000);
  const second = mount(t,id);
  assert.equal(requests.length, 2);
  assert.deepEqual(first.read().arrivals, []);
  assert.equal(first.read().arrivalStatus, "stale");
  t.mock.timers.tick(11_999);
  await flush();
  assert.equal(requests[1].aborted,false);
  t.mock.timers.tick(1);
  await flush();
  assert.equal(requests[1].aborted,true);
  assert.equal(second.read().arrivalStatus,"unavailable");
  assert.equal(first.read().arrivalStatus,"unavailable");
  assert.deepEqual(first.read().arrivals, []);
});

test("짧은 TTL 소비자는 먼저 연 화면의 더 긴 TTL을 물려받지 않는다", async t => {
  let count = 0;
  const url = "/api/client-short";
  browser(t, async () => Response.json({count:++count}));
  assert.deepEqual(await cachedJson(url,300_000), {count:1});
  t.mock.timers.tick(30_000);
  assert.deepEqual(await cachedJson(url,30_000), {count:2});
});

test("집 앞 버스는 분 경계, 상세는 30초, 원본 유효시간은 양쪽에서 우선한다",async t=>{
  const seen=[];
  browser(t,async url=>{
    const id=new URL(url,"https://example.invalid").searchParams.get("stationId");
    if (url.includes("&only=")) return live(id,{routes:[{name:"53"}],schedule_date:"2027-01-02"});
    seen.push([id, Date.now()-morning]);
    return live(id,{checked_at:stamp(-10_000)});
  });
  mount(t,"230001151");
  mount(t,"230001152",true);
  await flush();
  t.mock.timers.tick(30_000);await flush();
  assert.deepEqual(seen,[["230001151",0],["230001152",0],["230001152",30_000]]);
  t.mock.timers.tick(20_000);await flush();
  assert.deepEqual(seen.at(-1),["230001151",50_000]);
});

test("공고의 절대 만료가 탭의 30분 재사용과 5분 재시도보다 우선한다",async t=>{
  const times=[],received=[];
  browser(t,async()=>{
    times.push(Date.now());
    return Response.json({partial:times.length===1,validUntil:Date.now()+15_000,items:[times.length]});
  });
  const stop=pollJson("/api/jobs-absolute",1800_000,value=>received.push(value),300_000,data=>data.partial);
  t.after(stop);
  await flush();
  for (let i=1;i<=2;i++) {
    t.mock.timers.tick(14_999);
    assert.equal(times.length,i);
    t.mock.timers.tick(1);
    await flush();
    assert.equal(times.length,i+1);
  }
  assert.deepEqual(received.map(v=>v.items[0]),[1,2,3]);
});

test("학원 휴원·교습비는 자정에 지우고 숨긴 탭에서 돌아올 때 한 번만 다시 읽는다",async t=>{
  const requests=[], log=[];
  const late=Promise.withResolvers();
  const visible=browser(t,async()=>{
    requests.push(Date.now());
    if(requests.length===2) await late.promise;
    return Response.json({validUntil:Date.now()+60_000,day:requests.length});
  },Date.parse("2027-01-02T23:59:00+09:00"));
  const stop=pollJson("/api/academies-day",3600_000,value=>log.push(value.day),300_000,
    undefined,undefined,undefined,()=>log.push("clear"));
  t.after(stop);
  await flush();
  visible(true);t.mock.timers.tick(61_000);await flush();
  assert.equal(requests.length,1);
  visible();visible();
  assert.deepEqual(log,[1,"clear"]);
  assert.equal(requests.length,2);
  late.resolve();await flush();
  assert.deepEqual(log,[1,"clear",2]);
});
