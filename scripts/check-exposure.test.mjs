// node --experimental-strip-types --test scripts/check-exposure.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

// Run the real server loaders with Next's aliases, but without database/network refresh jobs.
registerHooks({
  resolve(specifier, context, next) {
    if (!context.parentURL?.startsWith(new URL("../src/", import.meta.url).href) ||
        !(specifier.startsWith("@/") || specifier.startsWith("."))) return next(specifier, context);
    if (specifier === "@/lib/live/local-refresh") {
      return { url: "data:text/javascript,export function kickLocalRefresh(){};export function refreshedCheckedAt(_,s){return s}", shortCircuit: true };
    }
    const url = specifier.startsWith("@/")
      ? new URL("../src/" + specifier.slice(2), import.meta.url)
      : new URL(specifier, context.parentURL);
    if (url.pathname.endsWith(".json")) return { url: url.href, shortCircuit: true, importAttributes: { type: "json" } };
    return next(url.href + ".ts", context);
  },
});

const { readDataJson } = await import("../src/lib/data.ts");
const { loadNeighborhood } = await import("../src/lib/local-data.ts");
const { nearbyAround } = await import("../src/lib/nearby.ts");
const { getOpenPlaces } = await import("../src/lib/live/places.ts");
const catalog = await import("../src/app/api/osan-catalog/route.ts");

test("상가와 동별 통계는 같은 데이터에서 계산한다", async () => {
  const [shops, city, buildings] = await Promise.all(["stores.json", "city_stats.json", "buildings.geojson"].map(readDataJson));
  assert.ok(shops.rows.some(([name]) => /마트|슈퍼/.test(name)));
  assert.ok(shops.rows.every(([name, type]) => type !== "음식" && !/식당|카페|커피/.test(name)));
  const stats = city.commercial_stores_2026_09;
  assert.equal(stats.total_stores, shops.rows.length);
  assert.equal(shops.count, shops.rows.length);
  assert.ok(!("음식" in stats.by_major_category));
  for (const [dong, count] of Object.entries(stats.by_dong)) {
    assert.equal(count, shops.rows.filter(row => row[4] === dong).length);
  }
  const labels = buildings.features.map(f => f.properties.n);
  assert.ok(labels.includes("진로마트"));
  assert.ok(!labels.some(n => /제일식당|버거킹|카페봄|갈비/.test(n)));
});

test("지도와 목록에서 음식점 부속 놀이터와 착한가격업소를 제외한다", async () => {
  const { items } = await catalog.GET().json();
  assert.ok(!items.some(x => x.id === "3082153"));
  const play = items.find(x => x.id === "15128240");
  assert.equal(play.count, play.rows.length);
  assert.ok(play.rows.some(([name]) => name === "파티놀터"));
  assert.ok(!JSON.stringify(play.rows).match(/식품접객|키즈카페/));
  const geo = await readDataJson("facilities.geojson");
  const points = geo.features.map(f => f.properties);
  assert.ok(!points.some(p => p.t === "goodprice_store"));
  assert.ok(points.some(p => p.n === "파티놀터"));
  assert.ok(points.filter(p => p.t === "indoor_playground").every(p => play.rows.some(([name]) => p.n === name)));
  for (const file of ["dong_stats.json", "manifest.json"]) {
    assert.ok(!JSON.stringify(await readDataJson(file)).includes("goodprice_store"));
  }
});

test("인허가·출처·생활가게와 영업시간 응답에서 음식점을 제외하고 시장과 공공기관의 중복을 막는다", async () => {
  const local = await loadNeighborhood("2026-12-31");
  assert.ok(local.places.some(x => x.category === "전통시장"));
  assert.ok(local.businesses.some(x => x.title.includes("담배소매인")));
  assert.ok(!/음식점|식품접객|착한가격|restaurant|카페/.test(JSON.stringify([local.businesses, local.sources, local.places])));
  const around = await nearbyAround(37.15, 127.07, 15000);
  assert.ok(around.life_places.some(p => p.name === "파티놀터"));
  assert.ok(!around.life_places.some(p => /^pl-00[1-5]$/.test(p.id)));
  for (const key of ["DATA_PROXY_BASE", "DATA_GO_KR_KEY", "GBIS_API_KEY"]) delete process.env[key];
  const live = await getOpenPlaces();
  assert.ok(!("restaurants" in live));
  const all = [...live.pharmacies, ...live.clinics, ...live.libraries, ...live.others];
  assert.deepEqual(new Set(all.map(x => x.kind)), new Set(["pharmacy", "clinic", "library"]));
});
