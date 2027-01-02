import { relayToken, authorized } from "../relay/test-auth.mjs";
// node --experimental-strip-types --test scripts/check-safekorea.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(name, context, next) {
    if (context.parentURL?.includes("/relay/src/") && name.startsWith("./") && !name.endsWith(".ts")) {
      return next(name + ".ts", context);
    }
    return next(name, context);
  },
});
const { default: worker, SafetySmsCache } = await import("../relay/src/index.ts");
const key = "fake-only+/=";
const row = {
  CRT_DT: "2026-12-31 23:44:00", RCPTN_RGN_NM: "경기도 평택시, 경기도 오산시",
  EMRG_STEP_NM: "안전안내", DST_SE_NM: "기타", MSG_CN: "  모의 자료\n원문 보존 ", SN: 1,
};
const success = (...body) => Response.json({ header: { resultCode: "00" }, body });
const request = (env, query = "") =>
  worker.fetch(authorized("https://relay.invalid/safekorea/sms" + query), {...env,OSAN_RELAY_TOKEN:relayToken}, {});

function setup(t, responder) {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T23:45:00+09:00") });
  const calls = t.mock.method(globalThis, "fetch", responder);
  const store = new Map();
  const state = { storage: { get: k => store.get(k), put: (k, value) => store.set(k, structuredClone(value)) } };
  const env = {
    SAFEKOREA_API_KEY: key, SAFEKOREA_APPROVED_DAILY: "300", SAFEKOREA_ENABLED: "true",
    SAFEKOREA_DAILY_CAP: "1", SAFEKOREA_COST: "confirmed-free",
    RATE_LIMITER: { limit: async () => ({ success: true }) },
    SAFEKOREA_CACHE: { idFromName: n => n, get: n => n === "osan-safekorea-sms" && cache },
  };
  let cache = new SafetySmsCache(state, env);
  return { env, calls, store, restart: () => { cache = new SafetySmsCache(state, env); } };
}

test("default off, each prerequisite mandatory, fixed upper bound and no user parameters", async t => {
  const { env, calls } = setup(t, () => success(row));
  for (const config of [{}, ...Object.keys(env).map(k => ({ ...env, [k]: undefined })),
    { ...env, SAFEKOREA_COST: "paid" }, { ...env, SAFEKOREA_DAILY_CAP: "289" },
    { ...env, SAFEKOREA_DAILY_CAP: "3", SAFEKOREA_APPROVED_DAILY: "2" },
    { ...env, SAFEKOREA_DAILY_CAP: "0" }, { ...env, SAFEKOREA_APPROVED_DAILY: "2e2" }]) {
    const res = await request(config);
    assert.equal(res.status, 503);
    const feed = await res.json();
    assert.equal(feed.unavailable, true);
    assert.equal(feed.fetchedAt, null);
    assert.ok(feed.url.startsWith("https://www.safekorea.go.kr/"));
  }
  assert.equal((await request(env, "?region=서울")).status, 400);
  assert.equal((await request({ ...env, RATE_LIMITER: { limit: () => ({ success: false }) } })).status, 429);
  assert.equal(calls.mock.callCount(), 0);
});

test("shared flight, fixed request, original text, exact recipients and rolling KST window", async t => {
  const { env, calls } = setup(t, () => success(row, row,
    { ...row, SN: 2, CRT_DT: "2026-12-30 23:45:01" },
    { ...row, SN: 3, CRT_DT: "2026-12-30 23:45:00" },
    { ...row, SN: 4, CRT_DT: "2026-12-31 23:45:01" },
    { ...row, SN: 5, RCPTN_RGN_NM: "경기도 화성시 오산동", MSG_CN: "오산시" },
    { ...row, SN: 6, RCPTN_RGN_NM: "오산시장" },
    { ...row, SN: 7, RCPTN_RGN_NM: "경기도 오산시 전체", CRT_DT: "2026-12-31 23:44:30" }));
  const results = await Promise.all(Array.from({ length: 20 }, () => request(env).then(r => r.json())));
  for (const feed of results) {
    assert.deepEqual(feed.messages.map(m => m.id), ["7", "1", "2"]);
    assert.equal(feed.messages[1].message, row.MSG_CN);
    assert.equal(feed.messages[1].createdAt, "2026-12-31T23:44:00+09:00");
    assert.equal(feed.partial, true);
    assert.equal(feed.unavailable, false);
  }
  const [url, options] = calls.mock.calls[0].arguments;
  assert.equal(url.origin + url.pathname, "https://www.safetydata.go.kr/V2/api/DSSP-IF-00247");
  assert.equal(options.redirect, "error");
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    serviceKey: key, pageNo: "1", numOfRows: "100", returnType: "json", rgnNm: "오산시", crtDt: "20261230",
  });
  t.mock.timers.tick(2000);
  assert.equal((await (await request(env)).json()).messages.length, 2);
  assert.equal(calls.mock.callCount(), 1);
});

test("failures spend a slot, no credential leak, cooldown survives restart, KST midnight resets", async t => {
  const { env, calls, restart, store } = setup(t, () => { throw Error(key); });
  const res = await request(env);
  assert.equal(res.status, 503);
  assert.ok(!(await res.text()).includes(key));
  assert.ok(!JSON.stringify([...store]).includes(key));
  restart();
  assert.equal((await request(env)).status, 503);
  t.mock.timers.tick(300000);
  assert.equal((await request(env)).status, 429);
  assert.equal(calls.mock.callCount(), 1);
  t.mock.timers.tick(600000);
  await request(env);
  assert.equal(calls.mock.callCount(), 2);
});

test("invalid payloads fail closed, never return last good message", async t => {
  const queue = [success(row), success({ ...row, CRT_DT: "2026-02-30 00:00:00" }),
    success({ ...row, MSG_CN: encodeURIComponent(key) }), Response.json({ header: { resultCode: "32" }, body: [row] }),
    new Response(key, { status: 500 }), new Response("x".repeat(1048577)), success({ ...row, SN: 1e18 })];
  const { env } = setup(t, () => queue.shift());
  env.SAFEKOREA_DAILY_CAP = "10";
  assert.equal((await request(env)).status, 200);
  for (let i = 0; i < 6; i++) {
    t.mock.timers.tick(300000);
    const res = await request(env);
    assert.equal(res.status, 503);
    assert.deepEqual((await res.json()).messages, []);
  }
  assert.equal(queue.length, 0);
});
