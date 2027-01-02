import { relayToken, authorized } from "./test-auth.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFile } from "node:fs/promises";

registerHooks({
  resolve(name, context, next) {
    if (context.parentURL?.includes("/relay/src/") && name.startsWith("./") && !name.endsWith(".ts")) {
      return next(name + ".ts", context);
    }
    return next(name, context);
  },
});
const { default: worker, PublicReadingCache } = await import("./src/index.ts");
const { readingTarget } = await import("./src/public-readings.ts");
const fake = "mock-auth+/=only";
const minute = 60_000;
const start = Date.parse("2027-01-02T12:01:00+09:00");

function environment(t, handler, initial = start) {
  let now = initial;
  t.mock.method(Date, "now", () => now);
  const calls = t.mock.method(globalThis, "fetch", handler);
  const objects = new Map();
  const stores = new Map();
  const ns = {
    idFromName: name => name,
    get(id) {
      if (!stores.has(id)) stores.set(id, new Map());
      const db = stores.get(id);
      const storage = {
        async get(k) {
          return structuredClone(Array.isArray(k) ? new Map(k.filter(key => db.has(key)).map(key => [key, db.get(key)])) : db.get(k));
        },
        async put(k, v) {
          if (v instanceof Uint8Array) assert.ok(v.length <= 96 * 1024);
          db.set(k, structuredClone(v));
        },
        async delete(keys) { for (const key of keys) db.delete(key); },
      };
      if (!objects.has(id)) objects.set(id, new PublicReadingCache({ storage }, env));
      return { fetch: url => objects.get(id).fetch(new Request(url)) };
    },
  };
  const env = {
    OSAN_RELAY_TOKEN:relayToken, KMA_AUTHKEY: fake, DATA_GO_KR_KEY: encodeURIComponent(fake),
    PUBLIC_READINGS_CACHE: ns, RATE_LIMITER: { limit: async () => ({success:true}) },
  };
  const jobs = [];
  const request = async (path, opts = {}) => {
    const res = await worker.fetch(authorized("https://test.invalid" + path, opts), env, {
      waitUntil: job => jobs.push(job),
    });
    await Promise.all(jobs);
    const text = await res.text();
    assert.ok(!text.includes(fake) && !text.includes(encodeURIComponent(fake)));
    return { status: res.status, data: JSON.parse(text), headers: res.headers };
  };
  return {
    request, calls, stores, env, restart: () => objects.clear(),
    advance: ms => {now += ms;}, time: () => now,
  };
}

function kma(url) {
  const query = new URL(url).searchParams;
  assert.equal(query.get("authKey"), fake);
  const field = {
    baseDate: query.get("base_date"), baseTime: query.get("base_time"),
    nx: +query.get("nx"), ny: +query.get("ny"), category: "T1H", obsrValue: "3.4",
  };
  return Response.json({ response: {
    header: { resultCode: "00", resultMsg: "private diagnostic" },
    body: { items: { item: [field] }, totalCount: 1 },
  } });
}

function air() {
  return Response.json({ response: {
    header: { resultCode: "00" },
    body: { items: [{ dataTime: "2027-01-02 11:00", pm10Value: "35", pm25Value: "18" }] },
  } });
}

function clinic(name = "시험의원") {
  return new Response("<response><header><resultCode>00</resultCode></header><body><items><item>" +
    "<dutyName>" + name + "</dutyName><dutyAddr>경기도 오산시</dutyAddr>" +
    "<dutyTime1s>0830</dutyTime1s><dutyTime1c>1830</dutyTime1c>" +
    "<notes>private diagnostic</notes></item></items><totalCount>1</totalCount></body></response>");
}

test("신규 바인딩은 이전 4개 마이그레이션과 기존 객체를 유지한다", async () => {
  const config = JSON.parse(await readFile(new URL("./wrangler.jsonc", import.meta.url), "utf8"));
  assert.deepEqual(config.migrations.map(m => m.tag),
    ["v1-its-cache", "v2-gbis-cache", "v3-tago-cache", "v4-public-readings", "v5-public-readings-budget"]);
  assert.deepEqual(config.migrations.at(-1).new_sqlite_classes, ["PublicReadingCache"]);
  assert.equal(config.durable_objects.bindings.find(b => b.name === "PUBLIC_READINGS_CACHE").class_name, "PublicReadingCache");
});

test("입력 범위·중복·인증 누락·할당량 제한에서 원본 요청이 없다", async t => {
  const f = environment(t, () => { throw Error("unexpected"); });
  for (const path of [
    "/kma/ncst?nx=62", "/kma/ncst?nx=62&ny=118&nx=62", "/kma/ultrafcst?nx=62&ny=119",
    "/kma/vilage?base_date=20270101", "/airkorea?stationName=x", "/airkorea?extra=1",
    "/nmc/clinic?pageNo=0", "/nmc/clinic?pageNo=05", "/nmc/clinic?pageNo=5",
    "/nmc/pharmacy?numOfRows=499", "/nmc/clinic?pageNo=2&pageNo=2", "/nmc/pharmacy?serviceKey=unexpected",
  ]) assert.equal((await f.request(path)).status, 400, path);
  assert.equal((await f.request("/nmc/clinic", {method:"POST"})).status, 404);
  f.env.KMA_AUTHKEY = "";
  assert.equal((await f.request("/kma/ncst")).status, 503);
  f.env.PUBLIC_READINGS_CACHE = undefined;
  assert.equal((await f.request("/nmc/pharmacy")).status, 503);
  f.env.RATE_LIMITER.limit = async () => ({ success:false });
  assert.equal((await f.request("/airkorea")).status, 429);
  assert.equal(f.calls.mock.callCount(), 0);
  assert.equal(f.stores.size, 0);
});

test("기상청 동시 50건과 기본 격자 표기 차이를 한 번으로 병합하고 새 발표 회차부터 갱신한다", async t => {
  const f = environment(t, (url, options) => {
    assert.equal(options.redirect, "manual");
    assert.ok(options.signal);
    return kma(url);
  });
  const responses = await Promise.all(Array.from({length:50}, (_, n) =>
    f.request("/kma/ncst" + (n % 2 ? "?ny=118&nx=62" : ""))));
  assert.equal(f.calls.mock.callCount(), 1);
  assert.ok(responses.every(r => r.status === 200 && r.data.response.body.items.item[0].baseTime === "1100"));
  assert.doesNotMatch(JSON.stringify(responses[0].data), /private diagnostic/);
  assert.match(responses[0].headers.get("Cache-Control"), /max-age=600/);
  f.restart();
  f.advance(38 * minute);
  const hit = await f.request("/kma/ncst");
  assert.equal(hit.headers.get("X-Cache"), "HIT");
  assert.match(hit.headers.get("Cache-Control"), /max-age=60,/);
  assert.equal(f.calls.mock.callCount(), 1);
  f.advance(minute);
  assert.equal((await f.request("/kma/ncst")).data.response.body.items.item[0].baseTime, "1200");
  assert.equal(f.calls.mock.callCount(), 2);
});

test("자정·발표 경계에서 초단기와 단기 예보의 회차 및 남은 수명 계산", () => {
  for (const [name, stamp, date, time, wait] of [
    ["ncst", "00:39", "20270101", "2300", 1],
    ["ncst", "00:40", "20270102", "0000", 60],
    ["ultrafcst", "00:44", "20270101", "2330", 1],
    ["ultrafcst", "00:45", "20270102", "0030", 60],
    ["vilage", "02:09", "20270101", "2300", 1],
    ["vilage", "02:10", "20270102", "0200", 180],
  ]) {
    const now = Date.parse("2027-01-02T"+stamp+":00+09:00");
    const source = readingTarget(new URL("https://test.invalid/kma/" + name), now);
    assert.equal(source.params.base_date, date);
    assert.equal(source.params.base_time, time);
    assert.equal(source.nextIssue - now, wait * minute);
  }
});

test("NMC는 XML의 선행 0을 보존하고 두 서비스·페이지 예산이 섞이지 않는다", async t => {
  const f = environment(t, url => {
    const q = new URL(url).searchParams;
    assert.equal(q.get("serviceKey"), fake);
    assert.equal(q.get("Q1"), "오산시");
    assert.equal(q.get("numOfRows"), "500");
    return clinic();
  });
  const res = await f.request("/nmc/clinic");
  assert.equal(res.status, 200);
  assert.equal(res.data.response.body.items.item[0].dutyTime1s, "0830");
  assert.doesNotMatch(JSON.stringify(res.data), /private diagnostic/);
  const captured = res.headers.get("X-Fetched-At");
  assert.equal(captured, new Date(f.time()).toISOString());
  f.advance(2 * minute);
  const cached = await f.request("/nmc/clinic?numOfRows=500&pageNo=1");
  assert.equal(cached.headers.get("X-Fetched-At"), captured);
  await f.request("/nmc/clinic?pageNo=4");
  await f.request("/nmc/pharmacy");
  assert.equal(f.calls.mock.callCount(), 3);
  f.advance(12 * 60 * minute);
  await f.request("/nmc/clinic");
  assert.equal(f.calls.mock.callCount(), 4);
});

test("큰 의료시설 응답은 UTF-8 조각으로 저장하고 재시작 후 복구한다", async t => {
  const rows = Array.from({ length:500 }, (_, i) => ({
    dutyName: "가".repeat(150) + i, dutyAddr: "경기도 오산시", dutyTime1s:"0830",
  }));
  const f = environment(t, () => Response.json({
    response:{header:{resultCode:"00"},body:{items:{item:rows},totalCount:500}},
  }));
  assert.equal((await f.request("/nmc/pharmacy")).status, 200);
  const db = f.stores.get("osan-pharmacy");
  assert.ok(db.get("ledger").records["/nmc/pharmacy:1"].parts > 1);
  f.restart();
  const data = await f.request("/nmc/pharmacy");
  assert.deepEqual(data.data.response.body.items.item, rows);
  assert.equal(f.calls.mock.callCount(), 1);
});

test("오산동 대기는 10분 동안 유지되며 엣지가 사라져도 전역 캐시가 이어진다", async t => {
  const edge = new Map();
  const saved = Object.getOwnPropertyDescriptor(globalThis, "caches");
  Object.defineProperty(globalThis, "caches", {configurable:true, value: { default: {
    match: async k => { const entry = edge.get(k.url); return entry && new Response(entry.body, { headers: entry.headers }); },
    put: async (k, v) => edge.set(k.url, { body: await v.text(), headers: v.headers }),
  } }});
  t.after(() => saved ? Object.defineProperty(globalThis, "caches", saved) : delete globalThis.caches);
  const f = environment(t, air);
  assert.equal((await f.request("/airkorea")).data.response.body.items[0].pm10Value, "35");
  f.advance(2 * minute);
  const second = await f.request("/airkorea?stationName=오산동");
  assert.equal(second.headers.get("X-Cache"), "HIT");
  assert.match(second.headers.get("Cache-Control"), /max-age=480,/);
  assert.equal(edge.size, 1);
  edge.clear();
  f.restart();
  f.advance(7 * minute);
  await f.request("/airkorea");
  assert.equal(f.calls.mock.callCount(), 1);
  f.advance(minute);
  await f.request("/airkorea");
  assert.equal(f.calls.mock.callCount(), 2);
});

test("응답 실패·리디렉션·키 노출·빈 기상 자료는 재시작해도 대기하며 같은 시도에 재호출하지 않는다", async t => {
  const outcomes = [
    () => { throw Error(fake); },
    () => new Response("<html>private diagnostic " + fake + "</html>"),
    () => new Response("bad", { status:302, headers:{Location:"https://example.invalid/?authKey="+fake} }),
    () => Response.json({response:{header:{resultCode:"03"}}}),
    () => new Response("bad", { headers:{"Content-Length":"6300000"} }),
    () => clinic(fake),
    () => clinic(encodeURIComponent(fake)),
  ];
  const f = environment(t, () => outcomes.shift()());
  for (const [i, path] of ["/kma/ncst","/kma/ultrafcst","/kma/vilage","/kma/ncst?nx=61&ny=118","/airkorea","/nmc/pharmacy","/nmc/clinic"].entries()) {
    const res = await f.request(path);
    assert.equal(res.status, 503);
    assert.equal(res.headers.get("Cache-Control"), "no-store");
    assert.equal(res.headers.get("Retry-After"), "60");
    assert.doesNotMatch(JSON.stringify(res.data), /private diagnostic|Location|upstreamBody/);
    f.restart();
    f.advance(10_000);
    assert.equal((await f.request(path)).headers.get("Retry-After"), "50");
    assert.equal(f.calls.mock.callCount(), i+1);
  }
});

test("429·게이트웨이 22는 같은 공급원 전체를 지연하고 다른 공급원 정상 요청은 허용한다", async t => {
  const f = environment(t, (url) => {
    if (url.includes("getUltraSrtNcst")) return new Response("", {status:429, headers:{"Retry-After":"3300"}});
    if (url.includes("getParmacy")) return new Response("<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>22</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>");
    if (url.includes("getUltraSrtFcst")) return kma(url);
    return air();
  });
  assert.equal((await f.request("/kma/ncst")).headers.get("Retry-After"), "3300");
  assert.equal((await f.request("/nmc/pharmacy")).headers.get("Retry-After"), "1800");
  f.restart();
  assert.equal((await f.request("/kma/ultrafcst?nx=61&ny=117")).status, 503);
  assert.equal((await f.request("/nmc/pharmacy?pageNo=4")).status, 503);
  assert.equal((await f.request("/airkorea")).status, 200);
  assert.equal(f.calls.mock.callCount(), 3);
  f.advance(55 * minute);
  assert.equal((await f.request("/kma/ultrafcst")).status, 200);
  assert.equal(f.calls.mock.callCount(), 4);
});

test("KST 날짜별 마지막 1회는 경쟁 중에도 한 번만 쓰며 다른 격자 할당량은 분리한다", async t => {
  const f = environment(t, kma, Date.parse("2027-01-02T23:58:00+09:00"));
  await f.request("/kma/ncst");
  const state = f.stores.get("osan-kma").get("ledger");
  state.calls["62,118"] = 71;
  const results = await Promise.all([f.request("/kma/ultrafcst"),f.request("/kma/vilage")]);
  assert.deepEqual(results.map(r => r.status).sort(), [200,503]);
  assert.equal(f.stores.get("osan-kma").get("ledger").calls["62,118"], 72);
  assert.equal((await f.request("/kma/ncst?nx=61&ny=118")).status, 200);
  assert.equal(f.calls.mock.callCount(), 3);
  const denied = results[0].status === 503 ? "/kma/ultrafcst" : "/kma/vilage";
  f.restart();
  assert.equal((await f.request(denied)).status, 503);
  f.advance(2 * minute);
  assert.equal((await f.request(denied)).status, 200);
  assert.equal(f.stores.get("osan-kma").get("ledger").calls["62,118"], 1);
});

test("저장소 예약 실패는 원본에 접근하지 않고 종료한다", async t => {
  const f = environment(t, air);
  const store = { get: async () => undefined, put: async () => { throw Error("offline"); } };
  const broken = new PublicReadingCache({storage:store},f.env);
  f.env.PUBLIC_READINGS_CACHE.get = () => ({ fetch: url => broken.fetch(new Request(url)) });
  assert.equal((await f.request("/airkorea")).status, 503);
  assert.equal(f.calls.mock.callCount(), 0);
});

test("보조 격자 동시 요청이 몰려도 기본 격자의 세 자료와 기존 캐시를 처리한다", async t => {
  const hold = Promise.withResolvers();
  const f = environment(t, async url => {
    const q = new URL(url).searchParams;
    if (q.get("nx") === "60" || q.get("nx") === "61") await hold.promise;
    return kma(url);
  });
  const pending = ["ncst", "ultrafcst", "vilage"].map(path => f.request("/kma/"+path+"?nx=60&ny=118"));
  for (let i=0; i<50 && f.calls.mock.callCount()<3; i++) await new Promise(resolve => setImmediate(resolve));
  assert.equal(f.calls.mock.callCount(), 3);
  const queued = await f.request("/kma/ncst?nx=61&ny=117");
  assert.equal(queued.status, 503);
  assert.equal(f.stores.get("osan-kma").get("ledger").calls["61,117"], undefined);
  const main = await Promise.all(["ncst","ultrafcst","vilage"].map(path => f.request("/kma/"+path)));
  assert.ok(main.every(r => r.status === 200));
  assert.equal(f.calls.mock.callCount(), 6);
  hold.resolve();
  assert.ok((await Promise.all(pending)).every(r => r.status === 200));
  assert.equal((await f.request("/kma/ncst?nx=61&ny=117")).status, 200);
});

test("의료시설 한 건의 주소 누락으로 해당 페이지 전체를 버리지 않는다", async t => {
  const f = environment(t, () => Response.json({ response: {
    header: { resultCode: "00" }, body: { totalCount: 3, items: { item: [
      { dutyName: "주소 누락", dutyAddr: "" },
      { dutyName: "오산약국", dutyAddr: "경기도 오산시" },
      { dutyName: "타 지역", dutyAddr: "경기도 수원시" },
    ] } },
  } }));
  const page = await f.request("/nmc/pharmacy");
  assert.equal(page.status, 200);
  assert.equal(page.data.response.body.totalCount, 3);
  assert.deepEqual(page.data.response.body.items.item.map(row => row.dutyName), ["오산약국"]);
});

test("병원 한 페이지의 반복 실패는 날짜별 한도와 대기 시간을 지키며 다른 페이지 예산과 독립적이다", async t => {
  const f = environment(t, url => new URL(url).searchParams.get("pageNo") === "1"
    ? new Response("", { status:503 }) : clinic());
  for (const wait of [60,120,240,480]) {
    const result = await f.request("/nmc/clinic");
    assert.equal(result.status, 503);
    assert.equal(result.headers.get("Retry-After"),String(wait));
    f.advance(wait * 1000);
  }
  f.restart();
  assert.equal((await f.request("/nmc/clinic")).status, 503);
  assert.equal(f.calls.mock.callCount(), 4);
  assert.equal((await f.request("/nmc/clinic?pageNo=2")).status, 200);
  assert.equal(f.calls.mock.callCount(), 5);
  f.advance(12 * 3_600_000);
  await f.request("/nmc/clinic");
  assert.equal(f.calls.mock.callCount(), 6);
});

test("크기 헤더 없는 초과 스트림을 중단하고 오류 대기 중 같은 키를 재시도하지 않는다", async t => {
  let cancelled = false;
  const f = environment(t, () => new Response(new ReadableStream({
    pull(controller) { controller.enqueue(new Uint8Array(1024 * 1024)); },
    cancel() { cancelled = true; },
  })));
  assert.equal((await f.request("/airkorea")).status, 503);
  assert.equal(cancelled, true);
  await f.request("/airkorea");
  assert.equal(f.calls.mock.callCount(), 1);
});

test("손상된 카운터는 예산을 초기화하지 않고 중단한다", async t => {
  const f = environment(t,air);
  await f.request("/airkorea");
  f.stores.get("osan-air").get("ledger").calls.osan = -1;
  f.advance(11 * minute);
  assert.equal((await f.request("/airkorea")).status, 503);
  assert.equal(f.calls.mock.callCount(), 1);
});

async function status(f, family) {
  const db = f.stores.get("osan-" + family);
  const before = structuredClone(db);
  const calls = f.calls.mock.callCount();
  const ns = f.env.PUBLIC_READINGS_CACHE;
  const res = await ns.get(ns.idFromName("osan-" + family)).fetch("https://readings.internal/status?family=" + family);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("Cache-Control"), /no-store/);
  assert.equal(f.calls.mock.callCount(), calls);
  assert.deepEqual(f.stores.get("osan-" + family), before ?? new Map());
  const payload = await res.json();
  const name = family === "kma" ? "weather" : family;
  assert.deepEqual(Object.keys(payload), [name]);
  return payload[name];
}

test("진단은 원본 조각과 인증 정보 없이 예산 장부 한 건만 읽고 가족·메서드를 고정한다", async t => {
  const calls = t.mock.method(globalThis, "fetch", () => assert.fail("provider call"));
  const reads = [];
  const storage = {
    async get(k) { reads.push(k); },
    async put() { assert.fail("write"); }, async delete() { assert.fail("delete"); },
  };
  const cache = new PublicReadingCache({storage}, {});
  const get = (q, method = "GET") => cache.fetch(new Request("https://readings.internal/status" + q, {method}));
  for (const q of ["", "?family=weather", "?family=__proto__", "?family=air&family=air", "?family=air&nx=61"]) {
    assert.equal((await get(q)).status, 400);
  }
  assert.equal((await get("?family=kma", "POST")).status, 400);
  assert.deepEqual(reads, []);
  assert.deepEqual(await (await get("?family=air")).json(), {air:{used:0, limit:168, reason:null}});
  assert.deepEqual(reads, ["ledger"]);
  storage.get = async () => { throw Error(fake); };
  const outage = await get("?family=kma");
  assert.equal(outage.status, 503);
  assert.deepEqual(await outage.json(), {});
  assert.equal(calls.mock.callCount(), 0);
});

test("시청 실황과 예보·인근 격자를 분리하고 재시작·한국 자정에도 원본 예약을 늘리지 않는다", async t => {
  const nearMidnight = Date.parse("2027-01-02T23:58:00+09:00");
  const f = environment(t, kma, nearMidnight);
  await f.request("/kma/ultrafcst");
  await f.request("/kma/ncst?nx=61&ny=118");
  assert.deepEqual(await status(f,"kma"), {used:2,limit:504,reason:null});
  await f.request("/kma/ncst");
  f.advance(minute);
  await f.request("/kma/vilage");
  f.restart();
  const details = {
    attemptedAt:nearMidnight, successAt:nearMidnight, observedAt:Date.parse("2027-01-02T23:00:00+09:00"),
    retryAt:Date.parse("2027-01-03T00:40:00+09:00"), limit:504, reason:null,
  };
  assert.deepEqual(await status(f,"kma"), {...details,used:4});
  f.advance(minute);
  assert.deepEqual(await status(f,"kma"), {...details,used:0});
  assert.equal(f.calls.mock.callCount(),4);
});

test("오산동 PM 관측과 수신 시각을 나누고 최신 조회 실패·가족 공통 제한을 별도로 보고한다", async t => {
  const replies = [
    () => Response.json({response:{header:{resultCode:"00"}, body:{items:[
      {dataTime:"2027-01-02 12:00",pm10Value:"-",pm25Value:" "},
      {dataTime:"2027-01-02 11:00",pm10Value:"0",pm25Value:"-"},
    ]}}}),
    () => {throw new DOMException(fake,"TimeoutError");},
    () => new Response(fake, {status:429,headers:{"Retry-After":"3100"}}),
    () => new Response(fake, {status:403}),
  ];
  const f = environment(t, () => replies.shift()());
  await f.request("/airkorea");
  const base = {limit:168, successAt:start, observedAt:Date.parse("2027-01-02T11:00:00+09:00")};
  assert.deepEqual(await status(f,"air"), {...base,used:1,attemptedAt:start,reason:null,retryAt:start+10*minute});
  f.advance(10*minute);
  await f.request("/airkorea");
  assert.deepEqual(await status(f,"air"), {...base,used:2,attemptedAt:f.time(),reason:"timeout",retryAt:f.time()+minute});
  f.advance(minute);
  await f.request("/airkorea");
  f.restart();
  assert.deepEqual(await status(f,"air"), {...base,used:3,attemptedAt:f.time(),reason:"quota",retryAt:f.time()+3100000});
  await f.request("/nmc/pharmacy?pageNo=2");
  assert.deepEqual(await status(f,"pharmacy"), {used:1,limit:16,reason:"denied",retryAt:f.time()+30*minute});
});

test("미래·불가능한 시각과 기온 없는 실황은 관측 성공이 아니다", async t => {
  const f = environment(t, async url => {
    if (url.includes("Ncst")) {
      const body = await kma(url).json();
      body.response.body.items.item[0].category = "PTY";
      return Response.json(body);
    }
    const body = await air().json();
    body.response.body.items[0].dataTime = f.time() === start ? "2026-02-30 12:00" : "2027-01-02 13:00";
    return Response.json(body);
  });
  for (const family of ["kma","air","air"]) {
    await f.request(family==="air"?"/airkorea":"/kma/ncst");
    const metric = await status(f,family);
    assert.equal(metric.observedAt,undefined);
    assert.equal(metric.successAt,undefined);
    assert.equal(metric.reason,"unavailable");
    if (family==="air") f.advance(10*minute);
  }
});

test("대기 24시 정각은 다음날 자정으로 처리하고 개별 일 예산 소진 시 재개 시각을 보존한다", async t => {
  const f = environment(t, async () => {
    const data = await air().json();
    data.response.body.items[0].dataTime = "2027-01-01 24:00";
    return Response.json(data);
  });
  await f.request("/airkorea");
  assert.equal((await status(f,"air")).observedAt, Date.parse("2027-01-02T00:00:00+09:00"));
  f.stores.get("osan-air").get("ledger").calls.osan = 168;
  f.advance(10*minute);
  assert.equal((await status(f,"air")).reason, "quota");
  assert.equal((await status(f,"air")).retryAt, Date.parse("2027-01-03T00:00:00+09:00"));
  assert.equal(f.calls.mock.callCount(),1);
});

test("병의원과 약국은 오산 첫 쪽 행수와 전체 예약 수를 분리하고 구형 명부·잘못된 사유를 안전하게 처리한다", async t => {
  const f = environment(t, url => url.includes("getParmacy") ? Response.json({response:{header:{resultCode:"03"}}}) :
    Response.json({response:{header:{resultCode:"00"},body:{totalCount:2,items:{item:[
      {dutyName:"병원",dutyAddr:"경기도 오산시"}, {dutyName:"다른 지역",dutyAddr:"화성시"},
    ]}}}}));
  await f.request("/nmc/clinic");
  await f.request("/nmc/pharmacy");
  f.advance(minute);
  await f.request("/nmc/clinic?pageNo=4");
  const base = {limit:16,attemptedAt:start,retryAt:start+720*minute,reason:"incomplete"};
  assert.deepEqual(await status(f,"clinic"), {...base,count:1,used:2});
  assert.deepEqual(await status(f,"pharmacy"), {...base,count:0,used:1});
  const ledger = f.stores.get("osan-clinic").get("ledger");
  ledger.records["/nmc/clinic:1"] = {parts:1,expires:start+720*minute,retryAt:0,failures:0};
  const legacy = {limit:16,used:2,retryAt:start+720*minute,reason:null};
  assert.deepEqual(await status(f,"clinic"), legacy);
  Object.assign(ledger.records["/nmc/clinic:1"], {attemptedAt:start,successAt:start,count:5});
  assert.deepEqual(await status(f,"clinic"), {...legacy,attemptedAt:start,count:5});
  Object.assign(ledger.records["/nmc/clinic:1"], {reason:fake,count:fake,attemptedAt:fake,observedAt:fake});
  assert.deepEqual(await status(f,"clinic"), {...legacy,reason:"unavailable"});
});

const medicalRow = i => ({
  hpid:"TEST-" + i, dutyName:"모의병원", dutyAddr:"경기도 오산시", wgs84Lat:"37.15", wgs84Lon:"127.07",
});
const medicalReply = (item,totalCount=item.length,pageNo="1") => Response.json({
  response:{header:{resultCode:"00"},body:{pageNo,totalCount,items:{item}}},
});

test("의료 명부의 첫 쪽 검증은 공개 응답을 바꾸지 않으며 정상 시각과 최근 수신 건수를 구분한다", async t => {
  const ok = medicalRow(1);
  let rows = [ok], total = 1, page = 1;
  const f = environment(t, () => medicalReply(rows,total,page));
  await f.request("/nmc/clinic");
  assert.deepEqual(await status(f,"clinic"), {
    limit:16, used:1, attemptedAt:start, successAt:start, retryAt:start+720*minute, count:1, reason:null,
  });
  for (const [records,reported,pageNo=1] of [
    [[ok,ok],2], [[{...ok,hpid:" "}],1], [[{...ok,hpid:null}],1],
    [[{...ok,wgs84Lat:null}],1], [[{...ok,wgs84Lon:""}],1], [[{...ok,wgs84Lon:"NaN"}],1],
    [[{...ok,wgs84Lat:91}],1], [[{...ok,wgs84Lon:181}],1], [[{...ok,wgs84Lat:0}],1],
    [[ok],0], [[ok],2001], [[ok],2], [[ok],1,2], [[ok],"bad"], [[],0],
  ]) {
    f.advance(720*minute);
    rows = records;
    total = reported;
    page = pageNo;
    const response = await f.request("/nmc/clinic");
    assert.equal(response.status,200);
    assert.deepEqual(response.data.response.body.items.item,rows);
    assert.equal((await f.request("/nmc/clinic")).headers.get("X-Cache"),"HIT");
    f.restart();
    const metric = await status(f,"clinic");
    assert.equal(metric.reason,"incomplete");
    assert.equal(metric.count,rows.length);
    assert.equal(metric.successAt,start);
    assert.equal(metric.attemptedAt,f.time());
    assert.equal(metric.retryAt,f.time()+720*minute);
    assert.doesNotMatch(JSON.stringify(metric),/TEST-|모의병원|경기도|wgs84/);
  }
  f.advance(720*minute);
  rows = Array.from({length:500},(_,i)=>medicalRow(i));
  total = 501;
  assert.equal((await f.request("/nmc/clinic")).status,200);
  assert.deepEqual(await status(f,"clinic"), {
    used:2,limit:16,attemptedAt:f.time(),successAt:f.time(),retryAt:f.time()+720*minute,count:500,reason:null,
  });
});

test("빈 응답으로 거부된 명부는 기존 오류 상태를 유지하고 0건으로 보고한다", async t => {
  const f = environment(t, () => medicalReply([],2));
  assert.equal((await f.request("/nmc/pharmacy")).status,503);
  assert.deepEqual(await status(f,"pharmacy"), {
    used:1,limit:16,attemptedAt:start,retryAt:start+minute,reason:"incomplete",count:0,
  });
  assert.equal(f.calls.mock.callCount(),1);
});

test("오산동 응답 순서가 다르거나 일부 농도가 잘못된 경우 앱과 같은 유효 관측 시각을 기록한다",async t=>{
  const f=environment(t,()=>Response.json({response:{header:{resultCode:"00"},body:{items:[
    {dataTime:"2027-01-02 13:00",pm10Value:7},
    {dataTime:"2027-01-02 12:00",pm10Value:"점검",pm25Value:-1},
    {dataTime:"2027-01-02 09:00",pm10Value:4},
    {dataTime:"2027-01-02 11:00",pm25Value:"0"},
  ]}}}));
  assert.equal((await f.request("/airkorea")).status,200);
  const current=await status(f,"air");
  assert.equal(current.observedAt,Date.parse("2027-01-02T11:00:00+09:00"));
  assert.equal(current.used,1);
});
