// node --experimental-strip-types --test scripts/check-usage.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import ts from "typescript";
import * as usage from "../src/lib/usage.ts";

registerHooks({
  resolve(id, context, next) {
    if (id === "@/lib/request-budget") return next(new URL("../src/lib/request-budget.ts", import.meta.url).href, context);
    if (id === "@/lib/usage") return next(new URL("../src/lib/usage.ts", import.meta.url).href, context);
    if (id === "@/lib/db") return { shortCircuit: true, url: "data:text/javascript,export const sql=(...p)=>globalThis.fakeSql(...p)" };
    return next(id, context);
  },
});

const usageClient = await import("../src/lib/usage-client.ts");
const { POST } = await import("../src/app/api/usage/route.ts");

function request(body, headers = {}, suffix = "") {
  return new Request("https://test.invalid/api/usage" + suffix, {
    method: "POST",
    headers: { "sec-fetch-site": "same-origin", "x-osan-consent": usage.usageConsent,
      "Content-Type": "text/plain", "content-length": String(body.length), ...headers },
    body,
  });
}

// Fixed local fixtures for hooks and JSX. Never load a script, contact a
// network host, or connect to an actual database.
function component(name, imports) {
  const code = ts.transpileModule(readFileSync(new URL("../src/components/" + name + ".tsx", import.meta.url), "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
  }).outputText;
  const result = {};
  const jsx = (type, props) => ({ type, props });
  new Function("require", "exports", code)(k => ({
    "@/lib/usage": usage, "@/lib/usage-client":usageClient, "react/jsx-runtime": { jsx, jsxs: jsx }, ...imports,
  })[k], result);
  return result;
}

test("동의가 없거나 주소·식별자·추가 정보가 있으면 저장하지 않는다", async () => {
  for (const bad of [{ "x-osan-consent": "" }, { "sec-fetch-site": "cross-site" }, { origin: "https://example.org" }]) {
    assert.equal((await POST(request("bus", bad))).status, 403);
  }
  for (const arg of [request("bus", {cookie:"id=fake"}), request("bus", {referer:"https://test.invalid/home"}),
    request("bus", {}, "?id=1"), request("bus#stop"), request("clinic"), request("map:37,127"),
    request('{"event":"bus"}'), request("bus", {"content-length":"1"})]) {
    assert.equal((await POST(arg)).status, 400);
  }
});

test("DB 미설정 시 한국 날짜가 바뀌면 미완성 묶음을 버리고 합계 10만 기록", async t => {
  delete process.env.DATABASE_URL;
  t.mock.timers.enable({apis:["Date"], now:Date.parse("2026-12-31T14:59:59Z")});
  const lines = [];
  t.mock.method(console, "info", s => lines.push(JSON.parse(s)));
  for (let i = 0; i < 9; i++) await POST(request("bus"));
  t.mock.timers.tick(1000);
  await POST(request("bus"));
  await POST(request("map"));
  assert.deepEqual(lines, []);
  for (let i = 0; i < 9; i++) assert.equal((await POST(request("bus"))).status, 204);
  assert.deepEqual(lines, [{type:"usage.batch",day:"2027-01-01",feature:"bus",total:10}]);
});

test("DB에는 날짜, 기능 코드만 바인딩하고 오류 때 개별 요청 로그를 남기지 않는다", async t => {
  process.env.DATABASE_URL = "test-double";
  const calls = [];
  globalThis.fakeSql = (...p) => calls.push(p);
  const migration = readFileSync(new URL("../migrations/004_usage.sql", import.meta.url), "utf8");
  for (const feature of usage.usageEvents) {
    assert.ok(migration.includes("'" + feature + "'"));
    assert.equal((await POST(request(feature))).status, 204);
  }
  assert.equal(calls.filter(([sql])=>/delete from usage_daily/i.test(sql)).length,1);
  for (const [sql, params] of calls) {
    assert.match(sql, /on conflict\(day, feature\) do update/i);
    assert.equal(params.length, 2);
    assert.match(params[0], /^\d{4}-\d{2}-\d{2}$/);
    assert.ok(usage.isUsageEvent(params[1]));
  }
  const info = t.mock.method(console, "info", () => {});
  globalThis.fakeSql = () => { throw new Error("fixture"); };
  assert.equal((await POST(request("bus"))).status, 503);
  assert.equal(info.mock.callCount(), 0);
  delete process.env.DATABASE_URL;
  delete globalThis.fakeSql;
});

test("동의 전 요청 0건, 마케팅 별도 선택, 통계 해제 시 진행 요청 취소", t => {
  const store = new Map();
  globalThis.window = Object.assign(new EventTarget(), {
    localStorage: { getItem: k => store.get(k), setItem: (k, v) => store.set(k,v), removeItem:k=>store.delete(k) },
  });
  globalThis.document = { visibilityState: "visible" };
  t.after(() => { delete globalThis.window; delete globalThis.document; });
  const sent = [];
  t.mock.method(globalThis, "fetch", async (path, init) => sent.push({path,init}));
  const { PrivacyChoices, recordUsage, useMarketingConsent } = component("PrivacyChoices", {
    react: { useState: () => ["",()=>{}], useSyncExternalStore: (_, snapshot) => snapshot() },
  });
  const toggle = (i, checked) => PrivacyChoices({marketingAvailable:true}).props.children.filter(el => el.type==="label")[i]
    .props.children[0].props.onChange({target:{checked}});
  recordUsage("pageview");
  toggle(1,true);
  assert.equal(useMarketingConsent(), true);
  recordUsage("bus");
  assert.equal(sent.length, 0);
  toggle(0,true);
  recordUsage("clinic");
  recordUsage("bus");
  assert.equal(sent.length, 1);
  const {path,init} = sent[0];
  assert.equal(path, "/api/usage");
  assert.equal(init.body, "bus");
  assert.equal(init.credentials, "omit");
  assert.equal(init.referrerPolicy, "no-referrer");
  toggle(0,false);
  assert.ok(init.signal.aborted);
  recordUsage("traffic");
  assert.equal(sent.length, 1);
  assert.equal(useMarketingConsent(), true);
  toggle(1,false);
  assert.equal(store.size, 0);
});

test("광고는 승인 배포·CMP·마케팅 모두 필요하며 테스트 스크립트는 메모리에만 존재", t => {
  const release = "test-review";
  const origin = "https://review.invalid";
  const review = {
    origin, publisher: "ca-pub-1111111111111111", slot: "1111111111", cmpId: 123, expires: "2099-01-01",
    release, commercialHosting: "licensed-host", weather: "absent", freeWeatherBlocked: true,
    isolatedPublicSite: true, verifiedPublisherAndSlot: true, adsTxtVerified: true, legalApproved: true,
  };
  const cmp = {id:123,adsPermitted:true};
  let consent = true;
  const scripts = [];
  process.env.NODE_ENV = "production";
  process.env.NEXT_PUBLIC_OSAN_AD_RELEASE = release;
  process.env.NEXT_PUBLIC_OSAN_AD_HOSTING = review.commercialHosting;
  process.env.NEXT_PUBLIC_OSAN_AD_WEATHER = review.weather;
  globalThis.window = Object.assign(new EventTarget(), { setTimeout: fn => fn(), setInterval: () => {} });
  window.top = window;
  globalThis.document = {referrer:"",createElement:()=>({}),head:{appendChild:s=>scripts.push(s)}};
  globalThis.location = {origin,pathname:"/sources",hash:"",search:""};
  t.after(() => { delete globalThis.window; delete globalThis.document; delete globalThis.location; });
  const { ReviewedAdSlot } = component("ReviewedAdSlot", {
    react: { useEffect: fn=>fn(),useRef:()=>({current:{}}) },
    "./PrivacyChoices": {useMarketingConsent:()=>consent},
  });
  for (const patch of [{legalApproved:false},{weather:"free"},{commercialHosting:"hobby"},
    {freeWeatherBlocked:false},{slot:"123"},{expires:"2020-01-01"},{verifiedPublisherAndSlot:false},{release:"other"}]) {
    assert.equal(ReviewedAdSlot({review:{...review,...patch},cmp}),null);
  }
  assert.equal(ReviewedAdSlot({review}),null);
  assert.equal(ReviewedAdSlot({review,cmp:{...cmp,adsPermitted:false}}),null);
  location.hash = "#map";
  assert.equal(ReviewedAdSlot({review,cmp}),null);
  location.hash = "";
  consent = false;
  assert.equal(ReviewedAdSlot({review,cmp}),null);
  assert.equal(scripts.length,0);
  consent = true;
  assert.equal(ReviewedAdSlot({review,cmp}).type,"aside");
  assert.equal(scripts.length,1);
  assert.equal(scripts[0].referrerPolicy,"no-referrer");
  scripts[0].onload();
  assert.deepEqual(window.adsbygoogle,[{}]);
});

test("한국 날짜가 바뀐 첫 쓰기에서만 90일 이전 집계를 지우고 실패 시 재시도한다",async t=>{
  process.env.DATABASE_URL="test-double";
  t.mock.timers.enable({apis:["Date"], now:Date.parse("2030-01-01T23:59:59+09:00")});
  const queries=[];
  globalThis.fakeSql=async sql=>{
    queries.push(sql);
    if(queries.length===1)throw Error("temporary");
  };
  t.after(()=>{delete process.env.DATABASE_URL;delete globalThis.fakeSql;});
  assert.equal((await POST(request("bus"))).status,503);
  const batch=()=>Promise.all(Array.from({length:20},()=>POST(request("map"))));
  for (const res of await batch()) assert.equal(res.status,204);
  assert.equal(queries.filter(q=>q.includes("delete from usage_daily")).length,2);
  t.mock.timers.tick(1000);
  await batch();
  assert.equal(queries.filter(q=>q.includes("delete from usage_daily")).length,3);
  assert.equal(queries.filter(q=>q.includes("insert into usage_daily")).length,41);
});
