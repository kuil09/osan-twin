// node --experimental-strip-types --test scripts/check-cameras.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(specifier, context, next) {
    if (!specifier.startsWith(".") || !context.parentURL?.endsWith("/live/cameras.ts")) return next(specifier, context);
    const url = new URL(specifier, context.parentURL).href;
    if (specifier.endsWith(".json")) return { url, shortCircuit: true, importAttributes: { type: "json" } };
    return next(url + ".ts", context);
  },
});

const { cameraService } = await import("../src/lib/live/cameras.ts");

// Synthetic strings only. No requests to cameras, gateways or the deployment.
const row = {
  cctvName: "[국도1]시험교차로",
  coordX: "127.0775", coordY: "37.1498",
  cctvUrl: "https://its.go.kr/example/test.m3u8",
};
const empty = { available: false, items: [] };
const unavailable = { available: false, url: null };

test("인증 미설정, 비정상 ID, 연결 실패는 공개 주소 없이 끝난다", async () => {
  let count = 0;
  const fail = async () => {
    count++;
    throw new Error("not exposed");
  };
  const off = cameraService(fail, () => "");
  assert.deepEqual(await off(null), empty);
  assert.deepEqual(await off("0".repeat(24)), unavailable);
  const lookup = cameraService(fail, () => "failure-fixture");
  assert.deepEqual(await lookup("https://example.org"), unavailable);
  assert.equal(count, 0);
  assert.deepEqual(await lookup(null), empty);
  assert.deepEqual(await lookup(null), empty);
  assert.equal(count, 2);
});

test("오산 경계 밖과 불필요 필드를 제거하고 선택한 지점만 시청 주소를 반환한다", async () => {
  const calls = [];
  const service = cameraService(async type => {
    calls.push(type);
    if (type === "its") return { response: { body: { items: { item: row } } } };
    return { body: { items: [
      { ...row, extra: "hidden" },
      { ...row, coordX: 126.996, coordY: 37.2002 },
      { ...row, coordX: 127.4 }, { ...row, coordX: NaN },
      { ...row, coordY: null }, { ...row, cctvName: "  " },
    ] } };
  }, () => "test-fixture");
  const results = await Promise.all(Array.from({ length: 8 }, () => service(null)));
  const { items, available } = results[0];
  assert.equal(items.length, 1);
  assert.equal(available, true);
  const { id } = items[0];
  assert.match(id, /^[a-f0-9]{24}$/);
  assert.deepEqual(items[0], { id, name: row.cctvName, lon: 127.0775, lat: 37.1498, provider: "국가교통정보센터" });
  assert.deepEqual(await service(id), { available: true, url: row.cctvUrl });
  assert.deepEqual(await service("f".repeat(24)), unavailable);
  assert.deepEqual(calls.sort(), ["ex", "its"]);
});

test("서명, 키, 개인정보, HTTP, 위장 도메인, 임의 링크를 전부 거부한다", async () => {
  const invalid = [
    "http://its.go.kr/a.m3u8", "https://its.go.kr.example.org/a.m3u8",
    "https://user@its.go.kr/a.mp4", "https://its.go.kr:8443/a.mp4",
    "https://its.go.kr/synthetic-fixture/a.mp4", "https://its.go.kr/path/010-0000-0000/a.mp4",
    "https://its.go.kr/index.html", "https://its.go.kr/file.mp4?signature=sample",
    "https://its.go.kr/file.m3u8#token", "https://its.go.kr/../a.m3u8",
  ];
  const service = cameraService(async type => type === "ex"
    ? { header: { resultCode: "01" }, body: { items: [row] } }
    : { body: { items: [
        ...invalid.map(cctvUrl => ({ ...row, cctvUrl })),
        { ...row, cctvName: "synthetic-fixture" },
        { ...row, cctvName: "문의 010-0000-0000" },
      ] } }, () => "synthetic-fixture");
  assert.deepEqual(await service(null), empty);
});
