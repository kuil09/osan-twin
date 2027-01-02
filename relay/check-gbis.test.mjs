import assert from "node:assert/strict";
import test from "node:test";
import { GbisCache, allowance, kstDay, refreshTtl } from "./src/gbis.ts";
import { GBIS_ROUTES, GBIS_STOPS } from "./src/allowlist.ts";

const startsAt = Date.parse("2027-01-02T12:00:00+09:00");
const stops = [...GBIS_STOPS];
const routes = [...GBIS_ROUTES];
const key = "fixture-only+/=";
const waitFor = async check => {
  for (let i=0; i<50 && !check(); i++) await new Promise(resolve => setImmediate(resolve));
  assert.ok(check(), "Request was incorrectly blocked by a different stop");
};

function ok(arrival = true, empty = false) {
  const name = arrival ? "busArrivalList" : "busLocationList";
  return Response.json({response:{
    msgHeader:{resultCode:empty ? "04" : "00", queryTime:"2027-01-02 12:00:00", detail:key},
    msgBody:{[name]:empty ? [] : [{ routeName:"7", predictTime1:3 }]},
  }});
}

function setup(t, provider, initial = startsAt) {
  let now = initial;
  t.mock.method(Date, "now", () => now);
  const calls = t.mock.method(globalThis, "fetch", provider);
  const db = new Map();
  const storage = {
    get: async k => structuredClone(db.get(k)),
    put: async (k, v) => db.set(k, structuredClone(v)),
  };
  const create = () => new GbisCache({storage}, {DATA_GO_KR_KEY:encodeURIComponent(key)});
  let cache = create();
  const request = async (id = stops[0], service = "arrival") => {
    const res = await cache.fetch(new Request("https://test.invalid/?service="+service+"&id="+id));
    const text = await res.text();
    assert.ok(!text.includes(key) && !text.includes(encodeURIComponent(key)));
    return { status:res.status, headers:res.headers, data:JSON.parse(text) };
  };
  return { db, request, storage, calls, restart: () => { cache = create(); }, advance:ms => {now+=ms;} };
}

test("동일 정류장 50건은 원본 1회, 다른 정류장과 노선은 첫 응답 전에도 처리한다", async t => {
  const gate = Promise.withResolvers();
  const f = setup(t, (url, options) => {
    assert.equal(options.redirect, "manual");
    assert.ok(options.signal);
    const q = new URL(url).searchParams;
    assert.equal(q.get("serviceKey"), key);
    if (q.get("stationId") === stops[0]) return gate.promise;
    return ok(q.has("stationId"));
  });
  const pending = Promise.all(Array.from({length:50}, () => f.request()));
  await waitFor(() => f.calls.mock.callCount() === 1);
  assert.equal(f.db.get("svc:arrival").budget.calls, 1);
  const other = f.request(stops[1]);
  const location = f.request(routes[0], "location");
  await waitFor(() => f.calls.mock.callCount() === 3);
  assert.equal((await other).status, 200);
  assert.equal((await location).status, 200);
  assert.equal((await f.request(stops[1])).headers.get("X-Cache"), "HIT");
  gate.resolve(ok());
  const results = await pending;
  assert.equal(results.filter(r => r.headers.get("X-GBIS-Upstream-Called") === "1").length, 1);
  assert.equal(results[0].headers.get("X-Cache"), "MISS");
  assert.equal(results[0].data.response.msgHeader.queryTime, "2027-01-02 12:00:00");
  assert.equal(f.db.get("svc:arrival").budget.calls, 2);
  assert.equal(f.db.get("svc:location").budget.calls, 1);
  assert.equal(f.calls.mock.callCount(), 3);
});

test("혼잡 시 캐시 적중과 별도 예산 노선은 유지하고 추가 미스는 한도 차감 없이 대기한다", async t => {
  const gates = Array.from({length:3}, () => Promise.withResolvers());
  const f = setup(t, url => {
    const stop = new URL(url).searchParams.get("stationId");
    if (stop === null) return ok(false);
    return gates[stops.indexOf(stop)]?.promise ?? ok();
  });
  await f.request(stops[5]);
  const pending = stops.slice(0,3).map(id => f.request(id));
  await waitFor(() => f.calls.mock.callCount() === 4);
  const busy = await f.request(stops[3]);
  assert.equal(busy.status, 503);
  assert.equal(busy.data.reason, "busy");
  assert.equal(busy.headers.get("Retry-After"), "30");
  assert.equal(busy.headers.get("X-GBIS-Upstream-Called"), "0");
  assert.equal((await f.request(stops[5])).headers.get("X-Cache"), "HIT");
  assert.equal((await f.request(routes[0], "location")).status, 200);
  for (const gate of gates) gate.resolve(ok());
  await Promise.all(pending);
  assert.equal(f.db.get("svc:arrival").budget.calls, 4);
  assert.equal((await f.request(stops[3])).status, 200);
});

test("늦은 성공이 다른 정류장의 429 및 Retry-After를 취소하지 않는다", async t => {
  const slow = Promise.withResolvers();
  const f = setup(t, url => {
    const id = new URL(url).searchParams.get("stationId");
    if (id === stops[0]) return slow.promise;
    if (id === stops[1]) return new Response(key, {status:429, headers:{"Retry-After":"2700"}});
    return ok(id !== null);
  });
  const first = f.request();
  await waitFor(() => f.calls.mock.callCount() === 1);
  const limit = await f.request(stops[1]);
  assert.equal(limit.status, 503);
  assert.equal(limit.data.reason, "quota-backoff");
  slow.resolve(ok());
  assert.equal((await first).status, 200);
  assert.equal(f.db.get("svc:arrival").budget.blockedUntil, startsAt + 2_700_000);
  f.restart();
  f.advance(31 * 60_000);
  const stale = await f.request();
  assert.equal(stale.headers.get("X-Stale"), "1");
  assert.equal(stale.headers.get("X-Stale-Reason"), "quota-backoff");
  assert.equal(stale.headers.get("Retry-After"), "600");
  assert.equal((await f.request(stops[2])).status, 503);
  assert.equal((await f.request(routes[0], "location")).status, 200);
  assert.equal(f.calls.mock.callCount(), 3);
  f.advance(14 * 60_000);
  assert.equal((await f.request(stops[2])).status, 200);
  assert.equal(f.calls.mock.callCount(), 4);
});

test("KST 자정을 끼고 이전 날짜의 예약이 새 날짜 카운터를 덮어쓰지 않는다", async t => {
  const gate = Promise.withResolvers();
  const f = setup(t, url => new URL(url).searchParams.get("stationId") === stops[0] ? gate.promise : ok(),
    Date.parse("2027-01-02T23:59:59+09:00"));
  const before = f.request();
  await waitFor(() => f.calls.mock.callCount() === 1);
  f.advance(1500);
  assert.equal((await f.request(stops[1])).status, 200);
  gate.resolve(new Response("<resultCode>22</resultCode>"));
  assert.equal((await before).status, 503);
  assert.equal(f.db.get("svc:arrival").budget.day, "2027-01-03");
  assert.equal(f.db.get("svc:arrival").budget.calls, 1);
  assert.equal((await f.request(stops[2])).status, 200);
  assert.equal(f.db.get("svc:arrival").budget.calls, 2);
});

test("HTTP 429의 날짜형 Retry-After는 자정 이후에도 유지한다", async t => {
  const now = Date.parse("2027-01-02T23:59:59+09:00");
  const f = setup(t, () => new Response("", {status:429,headers:{"Retry-After":new Date(now+3_600_000).toUTCString()}}), now);
  await f.request();
  f.advance(31*60_000);
  assert.equal((await f.request(stops[1])).data.reason, "quota-backoff");
  assert.equal(f.calls.mock.callCount(), 1);
});

test("KST 누적과 일일 상한 직전 동시 경쟁에서 추가 1회까지만 승인한다", async t => {
  const f = setup(t, () => ok());
  for (const now of [startsAt, startsAt + 11 * 3_600_000]) {
    if (now !== startsAt) f.advance(11 * 3_600_000);
    const cap = allowance(now);
    f.db.set("svc:arrival", {budget:{day:kstDay(now), calls:cap-1, blockedUntil:0}, keys:{}});
    const before = f.calls.mock.callCount();
    const results = await Promise.all(stops.slice(0,10).map(id => f.request(id)));
    assert.equal(f.calls.mock.callCount(), before+1);
    assert.equal(results.filter(r => r.status === 200).length, 1);
    assert.equal(f.db.get("svc:arrival").budget.calls, cap);
    assert.equal(results.filter(r => r.status === 503).every(r => r.data.reason === (cap === 850 ? "daily-budget" : "paced")), true);
  }
});

test("개별 오류 대기·빈 결과 교체·90초 새로고침 및 정류장별 간격을 유지한다", async t => {
  let n = 0;
  const f = setup(t, () => {
    n++;
    if (n === 2) throw Error("mock timeout");
    return ok(true, n === 4);
  });
  const fresh = await f.request();
  assert.equal(fresh.headers.get("X-GBIS-Refresh-Seconds"), "90");
  f.advance(90_000);
  assert.equal((await f.request()).headers.get("X-Stale"), "1");
  f.restart();
  assert.equal((await f.request()).headers.get("X-Stale-Reason"), "error-backoff");
  assert.equal((await f.request(stops[1])).status, 200);
  f.advance(60_000);
  const empty = await f.request();
  assert.equal(empty.headers.get("X-Empty"), "1");
  assert.deepEqual(empty.data.response.msgBody.busArrivalList, []);
  assert.equal(f.calls.mock.callCount(), 4);
  assert.equal(refreshTtl("arrival",2,startsAt), Math.ceil(86_400_000 * 2 / 850));
  assert.equal(refreshTtl("arrival",2,startsAt-10*3_600_000), 3*Math.ceil(86_400_000 * 2 / 850));
});

test("잘못된 내부 ID나 저장소 예약 실패에서 원본을 호출하지 않는다", async t => {
  const f = setup(t, () => ok());
  assert.equal((await f.request("123")).status, 400);
  assert.equal((await f.request(stops[0], "unknown")).status, 400);
  f.storage.put = async () => { throw Error("offline"); };
  await assert.rejects(f.request(), /offline/);
  assert.equal(f.calls.mock.callCount(), 0);
});

test("GBIS 연속 적중과 차단된 정류장은 매번 전체 상태를 다시 쓰지 않는다",async t=>{
  const f=setup(t,()=>ok());
  const put=t.mock.method(f.storage,"put");
  const first=await f.request();
  assert.equal(first.status,200);
  const before=put.mock.callCount();
  for(let i=0;i<25;i++) {
    f.advance(300);
    assert.equal((await f.request()).headers.get("X-Cache"),"HIT");
  }
  assert.equal(put.mock.callCount(),before);
  f.advance(8000);
  assert.equal((await f.request()).headers.get("X-Cache"),"HIT");
  assert.equal(put.mock.callCount(),before+1);
  f.db.get("svc:arrival").budget.calls=850;
  for(const s of stops.slice(1,20)) assert.equal((await f.request(s)).status,503);
  assert.equal(put.mock.callCount(),before+1);
  assert.equal(f.calls.mock.callCount(),1);
  f.restart();
  assert.equal((await f.request()).status,200);
});

test("GBIS 상태는 서비스 예산만 읽고 한국 자정 뒤에도 살아 있는 HTTP 대기를 보존한다", async t => {
  const midnight = Date.parse("2027-01-03T00:00:00+09:00");
  let now = midnight - 1;
  t.mock.method(Date,"now",() => now);
  const upstream = t.mock.method(globalThis,"fetch",assert.fail);
  const reads = [], put = t.mock.fn(assert.fail);
  const row = calls => Object.freeze({
    budget:Object.freeze({day:"2027-01-02",calls,blockedUntil:calls===850 ? 0 : midnight + 5000}),
    get keys(){ throw Error("stop data must not be inspected"); },
  });
  const rows = new Map([["svc:arrival",row(21)],["svc:location",row(850)]]);
  const storage = {get:async k => { reads.push(k); return rows.get(k); },put};
  const cache = new GbisCache({storage},{get DATA_GO_KR_KEY(){ throw Error("credential"); }});
  const status = (suffix="",method="GET") => cache.fetch(new Request("https://gbis-cache/status"+suffix,{method}));
  const res = await status();
  assert.equal(res.headers.get("cache-control"),"private, no-store");
  assert.deepEqual(await res.json(),{
    arrival:{used:21,limit:850,allowed:850,retryAt:midnight+5000,reason:"unavailable"},
    location:{used:850,limit:850,allowed:850,retryAt:midnight,reason:"quota"},
  });
  now = midnight;
  assert.deepEqual(await (await status()).json(),{
    arrival:{used:0,limit:850,allowed:150,retryAt:midnight+5000,reason:"unavailable"},
    location:{used:0,limit:850,allowed:150,retryAt:null,reason:null},
  });
  // Hitting the issuance limit cannot suppress a longer provider hold.
  rows.set("svc:arrival",{budget:{day:"2027-01-03",calls:150,blockedUntil:midnight+600_000}});
  rows.set("svc:location",{budget:{day:"2027-01-03",calls:150,blockedUntil:midnight+5_000}});
  const paced=midnight+Math.ceil(86400000/850);
  assert.deepEqual(await (await status()).json(),{
    arrival:{used:150,limit:850,allowed:150,retryAt:midnight+600_000,reason:"unavailable"},
    location:{used:150,limit:850,allowed:150,retryAt:paced,reason:"unavailable"},
  });
  now+=5_000;
  assert.equal((await (await status()).json()).location.reason,"quota");
  assert.equal((await status("?service=arrival&id="+stops[0])).status,400);
  assert.equal((await status("","POST")).status,400);
  assert.deepEqual(reads,Array(4).fill(["svc:arrival","svc:location"]).flat());
  storage.get = async () => { throw Error("internal storage detail"); };
  const failed = await status();
  assert.equal(failed.status,503);
  assert.equal(await failed.text(),"");
  assert.equal(put.mock.callCount(),0);
  assert.equal(upstream.mock.callCount(),0);
});
