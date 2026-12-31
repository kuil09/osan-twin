import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";

registerHooks({
  resolve(id, ctx, next) {
    if (id === "next/server") return { url:"data:text/javascript,export const NextResponse=Response", shortCircuit:true };
    if (!ctx.parentURL?.startsWith(new URL("../src/", import.meta.url).href)) return next(id,ctx);
    if (id.startsWith("@/")) id = new URL("../src/" + id.slice(2), import.meta.url).href;
    if (id.endsWith(".json")) return { ...next(id,ctx), importAttributes:{type:"json"} };
    if (id.startsWith(".") || id.startsWith("file:")) return next(id + ".ts",ctx);
    return next(id,ctx);
  },
});

const { GET } = await import("../src/app/api/data/[file]/route.ts");

test("#15 일반·지도·압축 공개 자료 모두 계약일 집계를 제외한다", async () => {
  for (const file of ["apt_profiles.json","dong_stats.json","city_stats.json"]) {
    for (const suffix of ["","?view=map","?format=gzip","?view=map&format=gzip"]) {
      const response = await GET(new Request("https://example.org/api/data/"+file+suffix), {params:Promise.resolve({file})});
      assert.equal(response.status, 200);
      const bytes = Buffer.from(await response.arrayBuffer());
      const raw = (suffix.includes("gzip") ? gunzipSync(bytes) : bytes).toString();
      assert.doesNotMatch(raw, /"transactions_1y"|"joined_with_molit_tx"|"real_estate_|"apt_sale_/);
      const data = JSON.parse(raw);
      if (file === "apt_profiles.json") assert.equal(data.complexes.filter(c => c.address && c.name).length,110);
      if (file === "dong_stats.json") assert.equal(data.features.length,8);
    }
  }
});

test("브라우저 동 경계에는 원본의 이름과 도형만 담는다", () => {
  const read = path => JSON.parse(readFileSync(new URL(path,import.meta.url)));
  const raw = read("../data/dong_stats.json");
  const boundary = read("../src/lib/map/district-boundaries.json");
  assert.deepEqual(boundary.features,raw.features.map(({properties:{name},geometry}) => ({properties:{name},geometry})));
});

test("기타 시설 지도에 2020년 지점이 다시 표시되지 않는다", async () => {
  const { readMapDataText } = await import("../src/lib/map/map-data.ts");
  const raw = JSON.parse(readFileSync(new URL("../data/facilities.geojson",import.meta.url)));
  const map = JSON.parse(await readMapDataText("facilities.geojson"));
  for (const t of ["public_toilet","ev_charger","heat_shelter","protected_tree","cctv_official"]) {
    assert.ok(raw.features.some(f => f.properties.t === t));
    assert.ok(!map.features.some(f => f.properties.t === t));
  }
  assert.ok(map.features.some(f => f.properties.t === "library"));
});
