// node --experimental-strip-types --test scripts/check-live-cache.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { cached, peekCache } from "../src/lib/live/cache.ts";

test("동시 요청은 하나로 병합하고 성공 시점부터 TTL을 계산한다", async t => {
  let now = 1000;
  t.mock.method(Date, "now", () => now);
  let calls = 0;
  const load = async () => ++calls;
  const get = () => cached("weather", 60000, load);
  const pending = Array.from({ length: 80 }, get);
  now += 5000;
  assert.deepEqual(await Promise.all(pending), Array(80).fill(1));
  now += 59999;
  assert.equal(await get(), 1);
  now++;
  assert.equal(await get(), 2);
});

test("장애 중 같은 키의 반복 요청만 차단하고 10초 후에는 한 번만 재시도한다", async t => {
  let now = 0;
  t.mock.method(Date, "now", () => now);
  const error = new Error("relay unavailable");
  let calls = 0;
  const get = () => cached("traffic", 60000, async () => {
    calls++;
    if (now < 10000) throw error;
    return "ok";
  });
  for (let round = 0; round < 50; round++) {
    const batch = await Promise.allSettled(Array.from({ length: 80 }, get));
    assert.ok(batch.every(item => item.status === "rejected" && item.reason === error));
    now += 200;
  }
  assert.equal(calls, 1);
  assert.equal(peekCache("traffic"), null);
  assert.deepEqual(await Promise.all([get(), get()]), ["ok", "ok"]);
  assert.equal(calls, 2);
});

test("실패해도 이전 성공값과 다른 키는 유지하고 만료된 값을 최신으로 반환하지 않는다", async t => {
  let now = 0;
  t.mock.method(Date, "now", () => now);
  const sample = { level: 3 };
  await cached("water", 500, async () => sample);
  now = 500;
  await assert.rejects(cached("water", 500, () => { throw new Error("timeout"); }), /timeout/);
  assert.equal(peekCache("water"), sample);
  assert.equal(await cached("air", 500, async () => 1), 1);
  assert.equal(await cached("water", 1000, async () => null), sample);
  now = 10499;
  await assert.rejects(cached("water", 500, async () => null), /timeout/);
  now++;
  assert.equal(await cached("water", 500, async () => 7), 7);
  assert.equal(peekCache("water"), 7);
});

test("TTL 0은 동시 호출만 병합하며 중계 서버가 보낸 갱신 일정을 바꾸지 않는다", async () => {
  let calls = 0;
  const load = async () => ({ status: "limited", expiresAt: ++calls });
  const get = () => cached("arrival", 0, load);
  const [a, b] = await Promise.all([get(), get()]);
  assert.equal(a, b);
  assert.equal(peekCache("arrival"), a);
  assert.equal((await get()).expiresAt, 2);
});

test("다음 발표 전에 시작한 요청이 발표 후 도착해도 갱신 기한을 뒤로 미루지 않는다",async t=>{
  let now=300;
  t.mock.method(Date,"now",()=>now);
  let calls=0;
  const get=until=>cached("short",30_000,async()=>{now+=100;return ++calls},until);
  assert.equal(await get(350),1);
  assert.deepEqual(await Promise.all(Array.from({length:25},()=>get(10_000))),Array(25).fill(2));
  assert.equal(await get(10_000),2);
  now=10_000;
  assert.equal(await get(11_000),3);
});
