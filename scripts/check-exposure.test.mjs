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

const { readMapDataText } = await import("../src/lib/map/map-data.ts");
const { isDining } = await import("../src/lib/public-exposure.ts");

test("음식점은 원본 상가와 통계에 유지하고 지도 상가·건물 전용 표기에서만 뺀다",async()=>{
  const all=await readDataJson("stores.json");
  const map=JSON.parse(await readMapDataText("stores.json"));
  assert.ok(all.rows.filter(([,type])=>type==="음식").length>3000);
  assert.deepEqual(map.rows,all.rows.filter(([,type])=>type!=="음식"));
  assert.equal(map.count,map.rows.length);
  const city=await readDataJson("city_stats.json");
  assert.ok(city.commercial_stores_2026_09.by_major_category["음식"]>0);
  const base=JSON.parse(await readMapDataText("buildings.geojson"));
  const raw=await readDataJson("buildings.geojson");
  assert.equal(base.features.length,raw.features.length);
  assert.ok(raw.features.some(f=>/제일식당|버거킹|카페봄|갈비/.test(f.properties.n)));
  assert.ok(!base.features.some(f=>/제일식당|버거킹|카페봄|갈비/.test(f.properties.n)));
});

test("착한가격업소·놀이터·영업시간·개폐업은 유지하고 맵에만 업종 필터를 적용한다",async()=>{
  const {items}=await catalog.GET().json();
  const price=items.find(x=>x.id==="3082153");
  assert.ok(price.rows.some(([name])=>name.includes("정옥숯불갈비")));
  const play=items.find(x=>x.id==="15128240");
  assert.ok(play.rows.some(([,text])=>text.includes("식품접객")));
  const geo=JSON.parse(await readMapDataText("facilities.geojson"));
  assert.ok(geo.features.some(f=>f.properties.n==="파티놀터"));
  assert.ok(!geo.features.some(f=>f.properties.n==="푸주옥(오산점)"));
  const local=await loadNeighborhood("2026-12-31");
  assert.ok(local.businesses.some(isDining));
  assert.ok(local.businesses.some(i=>!isDining(i)));
  const around=await nearbyAround(37.15,127.07,15000);
  assert.ok(!around.life_places.some(p=>/^pl-00[1-5]$/.test(p.id)));
  assert.ok(around.life_places.some(p=>p.name==="조아미용실"&&!isDining(p)));
  assert.ok(around.life_places.some(p=>p.name==="정옥숯불갈비"&&isDining(p)));
  for(const key of ["DATA_PROXY_BASE","DATA_GO_KR_KEY","GBIS_API_KEY"]) delete process.env[key];
  const live=await getOpenPlaces();
  assert.ok([...live.restaurants,...live.others].some(p=>p.kind==="restaurant"&&isDining(p)&&p.hours));
});
