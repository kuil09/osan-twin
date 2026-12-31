// node --experimental-strip-types --test scripts/check-traffic-lines.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import * as THREE from "three";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (!context.parentURL?.startsWith(src.href) ||
        !(specifier.startsWith("@/") || specifier.startsWith("."))) return next(specifier, context);
    const url = specifier.startsWith("@/")
      ? new URL(specifier.slice(2), src)
      : new URL(specifier, context.parentURL);
    return next(url.href + ".ts", context);
  },
});
const { buildRoads, createProjector } = await import("../src/lib/map/meshes.ts");
const { isTrafficFresh, trafficStyle } = await import("../src/lib/map/traffic-lines.ts");
const read = file => JSON.parse(readFileSync(new URL("../data/" + file, import.meta.url), "utf8"));
const terrain = read("terrain.json");
const projector = createProjector(terrain);
const feed = (roads, stamp = Date.now()) => ({
  roads: Object.entries(roads).map(([road, speed]) => ({ road, speed })),
  fetchedAt: new Date(stamp).toISOString(), stale: false, unavailable: false,
});

test("경기도 기준 속도 경계와 도로명 일치", () => {
  for (const [road, low, high] of [["경부고속도로", 40, 80], ["경기대로", 30, 40], ["경기대로25번길", 15, 25]]) {
    assert.deepEqual([low - 1, low, high - 1, high].map(s => trafficStyle(road, s).label),
      ["정체", "서행", "서행", "원활"]);
  }
  for (const speed of [0, -1, NaN, Infinity]) assert.equal(trafficStyle("오산로", speed), null);
  assert.equal(trafficStyle(" - ", 30), null);
});

test("새벽 6시와 자정을 지나도 실제 관측 후 10분 미만만 유효", () => {
  for (const time of ["2026-12-31T05:58:00+09:00","2026-12-31T23:59:00+09:00"]) {
    const start = Date.parse(time);
    const data = feed({ 오산로: 20 }, start);
    assert.equal(isTrafficFresh(data, start-1),false);
    assert.equal(isTrafficFresh(data, start+599999),true);
    assert.equal(isTrafficFresh(data, start+600000),false);
  }
});

test("곡선 중앙을 잇고 철도·자전거길과 미관측 도로는 그리지 않는다", t => {
  const coordinates = [[127.07, 37.15], [127.0703, 37.15], [127.0703, 37.1502]];
  const features = [["road", "secondary"], ["rail", "standard_gauge"], ["road", "cycleway"]]
    .map(([st, c]) => ({ type: "Feature", properties: { st, c, n: "오산로" },
      geometry: { type: "LineString", coordinates } }));
  const { roads, rails, traffic } = buildRoads({ type: "FeatureCollection", features }, terrain, projector);
  t.after(() => { traffic.dispose(); roads.dispose(); rails.dispose(); });
  const { mesh } = traffic;
  assert.equal(mesh.visible, false);
  traffic.update(feed({ 오산로: 17 }));
  assert.equal(mesh.visible, true);
  assert.equal(mesh.geometry.drawRange.count, 12);
  const pos = mesh.geometry.getAttribute("position");
  const xyz = i => new THREE.Vector3().fromBufferAttribute(pos, i);
  assert.deepEqual(xyz(1), xyz(6));
  assert.deepEqual(xyz(2), xyz(11));
  const center = xyz(1).lerp(xyz(2), .5);
  const bend = projector.xz(...coordinates[1]);
  assert.ok(Math.hypot(center.x - bend.x, center.z - bend.z) < .001);
  for (const data of [null, feed({}), feed({ 오산로1길: 20 }), feed({ 오산로: 0 }),
    { ...feed({ 오산로: 17 }), unavailable: true }, { ...feed({ 오산로: 17 }), stale: true },
    { ...feed({ 오산로: 17 }), fetchedAt: null }, feed({ 오산로: 17 }, Date.now() - 4 * 3600_000)]) {
    traffic.update(feed({ 오산로: 17 }));
    traffic.update(data);
    assert.equal(mesh.visible, false);
    assert.equal(mesh.geometry.drawRange.count, 0);
  }
});

test("오산 실제 도로망의 관측 이름만 한 메시에서 갱신하고 제거", t => {
  const { roads, rails, traffic } = buildRoads(read("roads.geojson"), terrain, projector);
  t.after(() => { traffic.dispose(); roads.dispose(); rails.dispose(); });
  const { mesh } = traffic;
  const root = new THREE.Group();
  root.add(mesh);
  const colors = mesh.geometry.getAttribute("color");
  const index = mesh.geometry.index;
  const observed = { 경기대로: 28, 경부고속도로: 72, 오산로: 34 };
  let total = 0;
  for (const [name, speed] of Object.entries(observed)) {
    traffic.update(feed({ [name]: speed }));
    const count = mesh.geometry.drawRange.count;
    assert.ok(count > 0 && count % 6 === 0);
    const expected = trafficStyle(name, speed).color.slice(1);
    for (let i = 0; i < count; i++) {
      assert.equal(new THREE.Color().fromBufferAttribute(colors, index.getX(i)).getHexString(), expected);
    }
    total += count;
  }
  traffic.update(feed(observed));
  assert.equal(mesh.geometry.drawRange.count, total);
  assert.equal(mesh.geometry.index, index);
  assert.equal(mesh.geometry.getAttribute("color"), colors);
  t.diagnostic("전체 " + colors.count / 6 + "개 구간 중 3개 도로 " + total / 6 + "개 구간");
  traffic.dispose();
  assert.equal(root.children.length, 0);
  assert.equal(mesh.visible, false);
});
