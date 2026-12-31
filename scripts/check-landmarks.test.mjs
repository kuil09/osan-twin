// node --experimental-strip-types --test scripts/check-landmarks.test.mjs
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
    if (url.pathname.endsWith(".json")) return { url: url.href, shortCircuit: true, importAttributes: { type: "json" } };
    return next(url.href + ".ts", context);
  },
});

const { drapeFacilities, miniatureScene } = await import("../src/lib/map/landmarks.ts");
const { sampleTerrain } = await import("../src/lib/map/project.ts");
const { layoutFacilities } = await import("../src/lib/map/facility-layout.ts");
const { createProjector, markersFromPoints } = await import("../src/lib/map/meshes.ts");
const { facilityGeometry } = await import("../src/lib/map/miniatures.ts");
const { sites } = await import("../src/lib/map/sites.ts");
const { civicPlaces } = await import("../src/lib/map/civic-places.ts");

const read = file => JSON.parse(readFileSync(new URL("../data/" + file, import.meta.url), "utf8"));
const terrain = read("terrain.json");
const projector = createProjector(terrain);
const land = read("landuse.geojson");
const roads = read("roads.geojson");

// Match CityMap's all-layers view, including closed facilities. No API calls or refresh timers.
const civic = civicPlaces.map(([kind, name, addr, lon, lat]) => ({
  lon, lat, props: { kind, name, addr, id: name, primary: 1, radius: kind === "school" ? 32 : 22 },
}));
const libraries = read("events.json").verified_services.libraries
  .filter(p => p.lat != null && p.lon != null)
  .map(p => ({ ...p, id: p.name, addr: p.address ?? "" }));
const places = [
  ["pharmacies", read("pharmacies.json").items],
  ["clinics", read("clinics.json").items],
  ["libraries", libraries],
].flatMap(([kind, items]) => items.filter(p => p.name !== "오산시보건소").map(({ lon, lat, id, name, addr }) => ({
  lon, lat, props: { kind, id, name, addr, radius: kind === "libraries" ? 19 : 13 },
})));
const markerKinds = {
  pharmacies: "pharmacy", clinics: "clinic", libraries: "library",
  school: "school", community_center: "community_center",
};
const focus = [
  ["오산 궐리사", "뉴월드마트"],
  ["성호초등학교", "오산오색시장"],
  ["이마트 오산점", "마더스약국"],
  ["고인돌공원", "금암리 지석묘군"],
  ["맑음터공원", "맑음터공원 캠핑장"],
];

// CityMap.markerMesh / writeInstances at scale 1. Use the actual baked geometry,
// including protrusions, rather than the layout's nominal collision rectangle.
function markerMeshes(records, mobile) {
  return Object.entries(markerKinds).map(([kind, model]) => {
    const batch = records.filter(r => r.props.kind === kind);
    assert.ok(batch.length, kind);
    const geometry = facilityGeometry(model, mobile);
    const radius = batch[0].props.radius;
    geometry.scale(radius, radius, radius);
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), batch.length);
    mesh.userData.siteIds = batch.map(r => r.props.id);
    const dummy = new THREE.Object3D();
    batch.forEach(({ y, props }, index) => {
      dummy.position.set(props.drawX, props.drawY ?? y, props.drawZ);
      dummy.rotation.y = Number(props.heading ?? 0);
      dummy.scale.setScalar(props.layoutScale);
      dummy.updateMatrix();
      mesh.setMatrixAt(index, dummy.matrix);
    });
    return mesh;
  });
}

// Union the world-space bounds of every transformed component by picking ID.
// The stadium is a standalone mesh, whereas landmark primitives share batches.
function measure(meshes) {
  const boxes = new Map();
  const matrix = new THREE.Matrix4();
  let parts = 0;
  for (const mesh of meshes) {
    mesh.updateMatrixWorld(true);
    mesh.geometry.computeBoundingBox();
    const ids = mesh.isInstancedMesh ? mesh.userData.siteIds : [mesh.userData.siteId];
    assert.equal(ids.length, mesh.isInstancedMesh ? mesh.count : 1);
    ids.forEach((id, i) => {
      assert.ok(id, "시설 ID가 없는 모델 조각");
      if (mesh.isInstancedMesh) {
        matrix.fromArray(mesh.instanceMatrix.array, i * 16).premultiply(mesh.matrixWorld);
      } else matrix.copy(mesh.matrixWorld);
      assert.ok(matrix.elements.every(Number.isFinite) && matrix.determinant() > 0, String(id));
      const bounds = mesh.geometry.boundingBox.clone().applyMatrix4(matrix);
      const box = boxes.get(id) ?? new THREE.Box3();
      boxes.set(id, box.union(bounds));
      parts++;
    });
  }
  return { boxes, parts };
}

const gap = (a, b, axis) => Math.max(a.min[axis] - b.max[axis], b.min[axis] - a.max[axis]);
const label = r => r.props.name + " (" + r.props.id + ")";

for (const mobile of [false, true]) {
  test((mobile ? "모바일" : "데스크톱") + " 전체 시설의 모델 크기·누락·중복·지면 투영 겹침", t => {
    const scene = miniatureScene(land, roads, terrain, projector, mobile);
    const points = [...civic, ...places].map(p => ({ ...p, props: { ...p.props } }));
    const markers = markersFromPoints(points, terrain, projector, 1);
    const records = [...markers.slice(0, civic.length), ...scene.siteRecords, ...markers.slice(civic.length)];
    const anchors = records.map(r => [r.x, r.y, r.z]);
    const expected = [...sites.map(s => s.id), ...points.map(p => p.props.id)];
    const actual = records.map(r => r.props.id);
    layoutFacilities(records);
    drapeFacilities(records, terrain, projector);
    for (const { x, y, z, props } of records) {
      const from = sampleTerrain(terrain, ...projector.lonLat(x, z));
      const to = sampleTerrain(terrain, ...projector.lonLat(props.drawX, props.drawZ));
      assert.ok(Math.abs(((props.drawY ?? y) - to) - (y - from)) < 1e-6, props.name);
    }
    scene.syncSites(new Date("2026-12-31T12:00:00+09:00"));
    const { boxes, parts } = measure([...scene.models, ...markerMeshes(markers, mobile)]);
    const duplicates = ids => ids.filter((id, i) => ids.indexOf(id) !== i);
    const missing = expected.filter(id => !boxes.has(id));
    const extra = [...boxes.keys()].filter(id => !expected.includes(id));
    const collisions = [], wrongSize = [];
    const measured = records.filter(r => boxes.has(r.props.id));
    const widths = [];
    for (const [i, a] of measured.entries()) {
      const p = a.props;
      const box = boxes.get(p.id);
      const size = box.getSize(new THREE.Vector3());
      widths.push(size.x);
      // A small tolerance accommodates Float32 instance coordinates in metres.
      const scale = p.layoutScale;
      if (!(scale > 0 && scale <= 1 && size.x > 0 && size.y > 0 && size.z > 0 &&
          Number.isFinite(size.length()) && size.x <= 2.2 * p.radius * scale + 0.002 &&
          size.z <= 2.44 * (p.halfDepth || p.radius) * scale + 0.002 &&
          p.drawX >= box.min.x && p.drawX <= box.max.x && p.drawZ >= box.min.z && p.drawZ <= box.max.z)) {
        wrongSize.push([label(a), size.toArray(), scale]);
      }
      for (let j = 0; j < i; j++) {
        const b = measured[j], other = boxes.get(b.props.id);
        const dx = gap(box, other, "x"), dz = gap(box, other, "z");
        if (dx < -0.002 && dz < -0.002) collisions.push([label(a), label(b), dx, dz]);
      }
    }
    const minimum = Math.min(...records.map(r => r.props.layoutScale));
    const counts = Object.keys(markerKinds).map(kind => kind + "=" + markers.filter(r => r.props.kind === kind).length);
    t.diagnostic("시설 " + boxes.size + "곳, 랜드마크 " + scene.siteRecords.length + "곳, " +
      counts.join(", ") + ", 조각 " + parts + "개, 폭 " + Math.min(...widths).toFixed(2) + "~" +
      Math.max(...widths).toFixed(2) + "m, 최소 배율 " + minimum.toFixed(4));
    t.diagnostic("겹침 " + collisions.length + "쌍, 크기 이상 " + wrongSize.length +
      "곳, 누락 " + missing.length + "곳, 중복 ID " + duplicates(actual).length + "개");
    const names = new Map(measured.map(r => [r.props.name, r]));
    for (const pair of focus) {
      const [a, b] = pair.map(name => names.get(name));
      assert.ok(a && b, "주요 시설 누락 " + pair.join(" / "));
      const left = boxes.get(a.props.id), right = boxes.get(b.props.id);
      const dx = gap(left, right, "x"), dz = gap(left, right, "z");
      t.diagnostic(pair.join(" / ") + " 지면 간격 " + Math.hypot(Math.max(0, dx), Math.max(0, dz)).toFixed(2) +
        "m, 배율 " + [a, b].map(r => r.props.layoutScale.toFixed(3)).join(" / "));
    }
    assert.deepEqual({ missing, extra, catalogDuplicates: duplicates(expected), duplicates: duplicates(actual),
      wrongSize, collisions }, { missing: [], extra: [], catalogDuplicates: [], duplicates: [], wrongSize: [], collisions: [] });
    assert.deepEqual(records.map(r => [r.x, r.y, r.z]), anchors);
    assert.deepEqual(actual.toSorted(), expected.toSorted());
    assert.equal(civic.filter(p => p.props.kind === "community_center").length, 8);
    const pins = scene.pins.filter(p => p.kind === "civic" || p.kind === "station");
    assert.deepEqual(pins.map(p => p.name).sort(), sites.map(s => s.name).sort());
    const moved = records.filter(r => r.props.drawY != null && r.y !== r.props.drawY);
    assert.ok(moved.length);
    for (const r of moved) Object.assign(r.props, { drawX: r.x, drawZ: r.z });
    drapeFacilities(moved, terrain, projector);
    for (const r of moved) assert.equal(r.props.drawY, r.y);
  });
}
