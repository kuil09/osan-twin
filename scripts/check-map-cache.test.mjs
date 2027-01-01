// node --experimental-strip-types --test scripts/check-map-cache.test.mjs
// No HTTP. The public handler runs against the checked-in deployment files.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { loadHandlers } from "./check-source-site.mjs";
import { mapFileUrl, mapRevisions } from "../src/lib/map/initial-files.ts";

const { GET } = await loadHandlers();
const origin = "https://example.invalid";
function request(file, path = "/api/data/" + file) {
  return GET(new Request(origin + path), { params: Promise.resolve({ file }) });
}
function rejected(result, status) {
  assert.equal(result.status, status);
  assert.equal(result.headers.get("Cache-Control"), "no-store");
  assert.equal(result.headers.get("CDN-Cache-Control"), null);
}

test("공개 가공본 해시와 일치하는 지도만 브라우저·CDN에서 연 단위로 재사용한다", async () => {
  const computed = {};
  for (const file of Object.keys(mapRevisions)) {
    const legacy = await request(file, "/api/data/" + file + "?view=map");
    assert.equal(legacy.status, 200);
    const bytes = Buffer.from(await legacy.arrayBuffer());
    computed[file] = createHash("sha256").update(bytes).digest("hex").slice(0, 24);
  }
  // A change to public bytes (including a corrected licence) requires a
  // revision update. Report every changed file in one run, never raw data.
  assert.deepEqual(mapRevisions, computed);
  for (const file of Object.keys(computed)) {
    for (const archive of [false, true]) {
      const result = await request(file, mapFileUrl(file, archive));
      assert.equal(result.status, 200);
      assert.equal(result.headers.get("Cache-Control"), "public, max-age=31536000, immutable");
      assert.equal(result.headers.get("CDN-Cache-Control"), "public, s-maxage=31536000, immutable");
      const body = Buffer.from(await result.arrayBuffer());
      assert.equal(createHash("sha256").update(archive ? gunzipSync(body) : body).digest("hex").slice(0,24), computed[file]);
    }
  }
});

test("일반 다운로드와 시점 자료는 짧게 유지하고 임의 버전은 차단한다", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-01T10:00:00+09:00") });
  const revision = mapRevisions["terrain.json"];
  for (const file of ["events.json", "live.json", "manifest.json", "terrain.json"]) {
    for (const suffix of ["", "?view=map", "?format=gzip", "?view=map&format=gzip"]) {
      const response = await request(file, "/api/data/" + file + suffix);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("Cache-Control"), "public, max-age=300, must-revalidate");
      assert.equal(response.headers.get("CDN-Cache-Control"), "public, s-maxage=300, must-revalidate");
    }
    if (file !== "terrain.json") {
      rejected(await request(file, "/api/data/" + file + "?view=map&v=" + revision), 400);
    }
  }
});

test("다른 파일명·중복 형식·위치·추적 쿼리·임의 버전은 공용 캐시에 남지 않는다", async () => {
  const file = "terrain.json";
  const v = mapRevisions[file];
  rejected(await request("unknown.json"), 404);
  rejected(await request(file, "/api/data/%74errain.json"), 404);
  for (const search of ["view=raw", "view=map&view=map", "format=zip", "format=gzip&format=gzip",
    "v=" + v, "view=map&v=", "view=map&v=3", "view=map&v=" + v + "&v=" + v,
    "view=map&format=gzip&v=" + v + "&lat=0", "address=test", "view=map&utm_id=x",
    "view=%6dap", "format=gzip&view=map", "view=map&"]) {
    rejected(await request(file, "/api/data/" + file + "?" + search), 400);
  }
  const old = await request(file, "/api/data/" + file + "?view=map&v=" + "f".repeat(24));
  rejected(old, 409);
  assert.deepEqual(await old.json(), { revisions: mapRevisions });
});

test("해시를 갱신하지 않고 배포해도 다른 자료가 같은 영구 URL에 저장되지 않는다", async () => {
  const file = "water.geojson";
  const saved = mapRevisions[file];
  try {
    mapRevisions[file] = "e".repeat(24);
    for (const archive of [false, true]) rejected(await request(file, mapFileUrl(file, archive)), 503);
  } finally {
    mapRevisions[file] = saved;
  }
});

function mockBrowser(t, response) {
  const previous = globalThis.window;
  globalThis.window = globalThis;
  t.after(() => { if (previous === undefined) delete globalThis.window; else globalThis.window = previous; });
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(init.referrerPolicy, "no-referrer");
    assert.match(url, /^\/api\/data\/[a-z_]+\.(?:geo)?json\?view=map&format=gzip&v=[a-f0-9]{24}$/);
    const file = new URL(url, origin).pathname.split("/").pop();
    calls.push({ file, url, signal: init.signal });
    return response(file, calls.length) ?? new Response(gzipSync(JSON.stringify({ index: calls.length })));
  });
  return calls;
}

test("배포가 바뀐 경우 이전 응답을 섞지 않고 기초 지도 한 묶음만 다시 읽는다", async t => {
  const { createBaseRequest } = await import("../src/lib/map/initial-files.ts?release");
  const revisions = { ...mapRevisions, "roads.geojson": "f".repeat(24) };
  const calls = mockBrowser(t, (file, n) => file === "roads.geojson" && n <= 6
    ? Response.json({ revisions }, { status: 409 }) : null);
  const base = createBaseRequest();
  const result = await base.take();
  assert.equal(calls.length, 12);
  assert.ok(calls.slice(0, 6).every(row => row.signal.aborted));
  assert.ok(calls.slice(6).every(row => row.url === mapFileUrl(row.file, true, revisions)));
  assert.deepEqual(result.map(row => row.index), [7, 8, 9, 10, 11, 12]);
  base.cancel();
});

test("연속 배포도 자동 재시도는 한 번으로 제한하고 알 수 없는 버전 형식은 무시한다", async t => {
  const { createBaseRequest } = await import("../src/lib/map/initial-files.ts?bounded");
  const changed = { ...mapRevisions, "roads.geojson": "f".repeat(24) };
  const calls = mockBrowser(t, (file, n) => {
    if (file !== "roads.geojson") return null;
    const revisions = n <= 6 ? changed : n <= 12 ? mapRevisions : { ...changed, "roads.geojson": "?bad" };
    return Response.json({ revisions }, { status: 409 });
  });
  const base = createBaseRequest();
  await assert.rejects(base.take());
  assert.equal(calls.length, 12);
  await assert.rejects(base.take());
  assert.equal(calls.length, 18);
  base.cancel();
});

test("추가 지도는 같은 기초 지도일 때만 갱신하고 교체된 기초 지도에는 붙이지 않는다", async t => {
  const { loadJson } = await import("../src/lib/map/initial-files.ts?overlay");
  const updated = { ...mapRevisions, "stores.json": "c".repeat(24) };
  const incompatible = { ...updated, "roads.geojson": "d".repeat(24), "stores.json": "b".repeat(24) };
  const calls = mockBrowser(t, (_, n) => n === 2 ? null :
    Response.json({ revisions: n === 1 ? updated : incompatible }, { status: 409 }));
  assert.deepEqual(await loadJson("stores.json"), { index: 2 });
  assert.equal(calls[1].url, mapFileUrl("stores.json", true, updated));
  await assert.rejects(loadJson("stores.json"), /갱신/);
  assert.equal(calls.length, 3);
});

test("화면이 닫힌 뒤 도착한 버전 충돌로 지도 요청을 되살리지 않는다", async t => {
  const { createBaseRequest } = await import("../src/lib/map/initial-files.ts?cancel");
  const revisions = { ...mapRevisions, "roads.geojson": "f".repeat(24) };
  const calls = mockBrowser(t, file => file === "roads.geojson"
    ? Response.json({ revisions }, { status: 409 }) : null);
  const base = createBaseRequest();
  const first = base.take();
  base.cancel();
  await assert.rejects(first);
  assert.equal(calls.length, 6);
  assert.ok(calls.every(row => row.signal.aborted));
});

test("압축을 지원하지 않는 브라우저도 같은 공개 버전의 JSON만 요청한다", async t => {
  const { loadJson } = await import("../src/lib/map/initial-files.ts?plain");
  const previous = Object.getOwnPropertyDescriptor(globalThis, "DecompressionStream");
  Object.defineProperty(globalThis, "DecompressionStream", { configurable: true, value: undefined });
  t.after(() => { Object.defineProperty(globalThis, "DecompressionStream", previous); });
  const file = "buildings.geojson";
  const spy = t.mock.method(globalThis, "fetch", async (path, init) => {
    assert.equal(path, mapFileUrl(file, false));
    assert.equal(init.referrerPolicy, "no-referrer");
    return Response.json({ plain: true });
  });
  assert.deepEqual(await loadJson(file), { plain: true });
  assert.equal(spy.mock.callCount(), 1);
});
