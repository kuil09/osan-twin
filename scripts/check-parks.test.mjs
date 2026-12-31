// node --experimental-strip-types --test scripts/check-parks.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parks, peacePark, parkSource } from "../src/lib/map/parks.ts";
import { pointInRing } from "../src/lib/map/project.ts";

const read = file => JSON.parse(readFileSync(new URL("../data/" + file, import.meta.url), "utf8")).features;
const inside = (site, polygon) => polygon.reduce((inArea, ring) =>
  inArea !== pointInRing(site.lon, site.lat, ring.map(([x, z]) => ({ x, z }))), false);

test("2026-12-15 오산시 1만㎡ 이상 공원 31곳을 중복 없이 구분한다", () => {
  assert.equal(peacePark.id, "jukmiryeong-peace-park");
  assert.equal(peacePark.areaM2, 211486);
  assert.ok(!parks.some(site => site.id === peacePark.id || site.id === "malgeumteo-camping"));
  const all = [...parks, peacePark];
  assert.equal(all.length, 31);
  assert.equal(new Set(all.map(site => site.id)).size, 31);
  assert.equal(new Set(all.map(site => site.managementId)).size, 31);
  assert.equal(all.reduce((sum, p) => sum + p.areaM2, 0), 1644010);
  const districts = read("dong_stats.json").flatMap(({ geometry }) =>
    geometry.type === "Polygon" ? [geometry.coordinates] : geometry.coordinates);
  for (const site of all) {
    assert.ok(districts.some(polygon => inside(site, polygon)), site.name);
    assert.ok(site.areaM2 >= 10000);
    assert.equal(site.referenceDate, "2026-12-15");
    assert.equal(site.areaSource, parkSource);
    assert.match(site.managementId, /^41370-\d{5}$/);
    assert.match(site.manager, /도시공원과/);
    assert.match(site.phone, /^031-8036-\d{4}$/);
    for (const url of [site.url, site.noticeUrl, site.managerUrl, site.coordSource]) {
      assert.equal(new URL(url).protocol, "https:");
    }
  }
});

test("고인돌·맑음터 모델은 앱 공원 경계 내부에 있고 원래 행정 좌표를 별도 보존한다", () => {
  const land = read("landuse.geojson");
  const facilities = read("facilities.geojson");
  for (const [id, shape, sourceName, area] of [
    ["goindol-park", "고인돌공원", "고인돌역사공원", 94292],
    ["malgeumteo-park", "오산 맑음터공원", "맑음터공원", 89215],
  ]) {
    const park = parks.find(p => p.id === id);
    const polygon = land.find(f => f.properties.name === shape).geometry.coordinates;
    assert.ok(inside(park, polygon), shape);
    const [lon, lat] = facilities.find(f => f.properties.t === "urban_park" && f.properties.n === sourceName).geometry.coordinates;
    assert.ok(Math.abs(park.sourceLat - lat) < 0.00001 && Math.abs(park.sourceLon - lon) < 0.00001);
    assert.equal(park.areaM2, area);
    assert.ok(park.amenities.includes("화장실"));
  }
});
