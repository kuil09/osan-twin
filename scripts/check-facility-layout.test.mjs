// node --experimental-strip-types --test scripts/check-facility-layout.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { layoutFacilities } from "../src/lib/map/facility-layout.ts";
import { civicPlaces } from "../src/lib/map/civic-places.ts";
import { facilityGeometry } from "../src/lib/map/miniatures.ts";
import { makeProjector } from "../src/lib/map/project.ts";

const data = name => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));
const projector = makeProjector(data("terrain").bounds);
const radius = {
  clinics: 20, pharmacies: 20, restaurants: 19, libraries: 29, school: 50, community_center: 32,
  home: 31, stop: 17, shop: 21, event: 21, vet: 19, grocery: 30, mart: 34,
};
const models = { clinics: "clinic", pharmacies: "pharmacy", restaurants: "restaurant", libraries: "library" };

// Independent of the placement algorithm: measure real geometry including
// eaves, protruding signs and awnings for both mobile and desktop models.
const bounds = new Map();
function box({ x, z, props }, laidOut, mobile) {
  const key = props.kind + mobile;
  if (!bounds.has(key)) {
    const geometry = facilityGeometry(models[props.kind] ?? props.kind, mobile);
    geometry.computeBoundingBox();
    bounds.set(key, geometry.boundingBox);
    geometry.dispose();
  }
  const { min, max } = bounds.get(key);
  const scale = (props.radius ?? radius[props.kind]) * (laidOut ? props.layoutScale : 1);
  const cx = laidOut ? props.drawX : x, cz = laidOut ? props.drawZ : z;
  return [cx + min.x * scale, cx + max.x * scale, cz + min.z * scale, cz + max.z * scale];
}

function overlaps(records, laidOut, mobile) {
  const boxes = records.map(record => box(record, laidOut, mobile));
  let count = 0;
  for (let i = 0; i < boxes.length; i++) {
    const [left, right, back, front] = boxes[i];
    for (let j = 0; j < i; j++) {
      const [x0, x1, z0, z1] = boxes[j];
      if (left < x1 && right > x0 && back < z1 && front > z0) count++;
    }
  }
  return count;
}

function verify(records) {
  const original = structuredClone(records);
  const identities = records.slice();
  layoutFacilities(records);
  assert.equal(records.length, original.length);
  records.forEach((record, i) => {
    assert.equal(record, identities[i], "picking order changed");
    const { drawX, drawZ, layoutScale, ...props } = record.props;
    const prior = original[i];
    for (const key of ["drawX", "drawZ", "layoutScale"]) delete prior.props[key];
    assert.deepEqual({ ...record, props }, prior);
    assert.ok(layoutScale > 0 && layoutScale <= 1, `invalid scale for ${props.id}`);
    assert.ok(Math.hypot(drawX - record.x, drawZ - record.z) <= 10.000001, `displaced ${props.id}`);
  });
  for (const mobile of [true, false]) assert.equal(overlaps(records, true, mobile), 0);
  const result = structuredClone(records);
  layoutFacilities(records);
  assert.deepEqual(records, result);
}

function site(kind, x, z, id, addr = "") {
  return { x, y: 12, z, props: { kind, id, addr } };
}

test("실제 병원·약국과 공공시설의 지면 겹침을 없애고 모든 시설을 보존한다", t => {
  const medical = ["pharmacies", "clinics"].flatMap(kind => data(kind).items
    .filter(item => item.name !== "오산시보건소")
    .map(({ lat, lon, id, addr }) => ({ ...site(kind, 0, 0, id, addr), ...projector.xz(lon, lat) })));
  const civic = civicPlaces.map(([kind, id, addr, lon, lat]) =>
    ({ ...site(kind, 0, 0, id, addr), ...projector.xz(lon, lat) }));
  const libraries = data("events").verified_services.libraries.map(({ name, address, lon, lat }) =>
    ({ ...site("libraries", 0, 0, name, address), ...projector.xz(lon, lat) }));
  assert.ok(medical.length >= 350 && civic.length >= 50 && libraries.length > 0);
  for (const batch of [medical, [...structuredClone(medical), ...civic, ...libraries]]) {
    const before = overlaps(batch, false, false);
    assert.ok(before > 0);
    verify(batch);
    t.diagnostic(`${batch.length}곳의 겹침 ${before}쌍 → 0쌍`);
  }
});

test("동일 좌표와 인접한 건물은 등록·삭제·순서 변경 후에도 안정적으로 배치한다", () => {
  const records = Array.from({ length: 9 }, (_, i) => site(
    i % 2 ? "clinics" : "pharmacies", i < 5 ? 0 : i - 6, i < 5 ? 0 : i - 4, String(i), `오산시 경기대로 154, ${i + 1}층`,
  ));
  const isolated = site("school", 500, -500, "far");
  records.push(isolated);
  verify(records);
  const initial = structuredClone(records);
  const extra = site("vet", -2, 2, "new");
  records.push(extra);
  verify(records);
  assert.deepEqual(isolated, initial.at(-1));
  records.pop();
  records.reverse();
  verify(records);
  assert.deepEqual(records.reverse(), initial);
});

test("주택·정류장·행사·상점과 지정 반경을 적용한 병원 및 마트도 겹치지 않는다", () => {
  const records = Object.keys(radius).map((kind, i) => {
    const record = site(kind, (i % 4) * 8 - 12, Math.floor(i / 4) * 9 - 10, kind);
    if (["vet", "grocery", "mart"].includes(kind)) record.props.radius = radius[kind];
    return record;
  });
  // A custom radius must override the default even across spatial hash cells.
  const enlarged = site("shop", 90, 0, "large");
  enlarged.props.radius = 95;
  verify([...records, enlarged]);
});
