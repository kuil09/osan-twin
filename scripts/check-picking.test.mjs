// node --experimental-strip-types --test scripts/check-picking.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import * as THREE from "three";
import ts from "typescript";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (!context.parentURL?.startsWith(src.href) ||
        !(specifier.startsWith("@/") || specifier.startsWith("."))) return next(specifier, context);
    const url = specifier.startsWith("@/") ? new URL(specifier.slice(2), src) : new URL(specifier, context.parentURL);
    if (url.pathname.endsWith(".json")) return { url: url.href, shortCircuit: true, importAttributes: { type: "json" } };
    return next(url.href + ".ts", context);
  },
});

const { drapeFacilities, miniatureScene } = await import("../src/lib/map/landmarks.ts");
const { layoutFacilities } = await import("../src/lib/map/facility-layout.ts");
const { createProjector, markersFromPoints } = await import("../src/lib/map/meshes.ts");
const { facilityGeometry } = await import("../src/lib/map/miniatures.ts");
const { civicPlaces } = await import("../src/lib/map/civic-places.ts");
const { placeMapCamera } = await import("../src/lib/map/camera.ts");

// Exercise the actual event handler without starting React, a browser or WebGL.
const source = readFileSync(new URL("components/CityMap.tsx", src), "utf8");
const ast = ts.createSourceFile("CityMap.tsx", source, ts.ScriptTarget.Latest, true);
function picker(node) {
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === "pick" &&
      node.initializer && ts.isArrowFunction(node.initializer)) return node.initializer.getText(ast);
  return ts.forEachChild(node, picker);
}
const handler = picker(ast);
assert.ok(handler);
const js = ts.transpileModule("(" + handler + ")", { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
const read = file => JSON.parse(readFileSync(new URL("../data/" + file, import.meta.url), "utf8"));
const terrain = read("terrain.json"), projector = createProjector(terrain);
const scene = miniatureScene(read("landuse.geojson"), read("roads.geojson"), terrain, projector);
const civic = markersFromPoints(civicPlaces.map(([kind, name, addr, lon, lat]) => ({
  lon, lat, props: { kind, name, addr, id: name, primary: 1, radius: kind === "school" ? 32 : 22 },
})), terrain, projector, 1);
const placeLayers = ["pharmacies", "clinics", "libraries"];
const placeRecords = Object.fromEntries(placeLayers.map(kind => {
  const rows = kind === "libraries" ? read("events.json").verified_services.libraries : read(kind + ".json").items;
  return [kind, markersFromPoints(rows.filter(p => p.name !== "오산시보건소").map(p => ({
    lon: p.lon, lat: p.lat, props: { kind, id: p.id ?? p.name, name: p.name, addr: p.addr ?? p.address,
      radius: kind === "libraries" ? 19 : 13 },
  })), terrain, projector, 1)];
}));
const allRecords = [...civic, ...scene.siteRecords, ...Object.values(placeRecords).flat()];
layoutFacilities(allRecords);
drapeFacilities(allRecords, terrain, projector);
scene.syncSites(new Date("2026-12-31T12:00:00+09:00"));
for (const mesh of scene.models) mesh.updateMatrixWorld();

function markers(records, model) {
  const geometry = facilityGeometry(model, false);
  const radius = records[0].props.radius;
  geometry.scale(radius, radius, radius);
  const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshBasicMaterial(), records.length);
  records.forEach(({ y, props: p }, i) => {
    mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(p.layoutScale, p.layoutScale, p.layoutScale)
      .setPosition(p.drawX, p.drawY ?? y, p.drawZ));
  });
  mesh.userData.records = records;
  return mesh;
}

function click(camera, pointer, groups, overrides = {}) {
  const location = {};
  let result;
  const context = {
    THREE, selectedMark: "", camera, pointer, setPointer() {}, raycaster: new THREE.Raycaster(),
    mobile: false, groups, layersRef: { current: Object.fromEntries(Object.keys(groups).map(k => [k, true])) },
    scenery: scene, extras: new Map(), placeLayers, placeRecords, location, onMarkerRef: { current: null },
    gaugeMesh: null, gaugeDetail: null,
    buildings: null, terrainGrid: null, setDetail: value => { result = value?.title; },
    showLiveDetail: record => { result = record.props.id; }, ...overrides,
  };
  runInNewContext(js, context)({});
  return location.href ?? result;
}

test("작은도서관 두 곳은 건물 레이어와 독립적으로 도서관을 켤 때만 선택", () => {
  const camera = new THREE.PerspectiveCamera(38, 1, 2, 40000);
  const pointer = new THREE.Vector2();
  const groups = { buildings: new THREE.Group(), libraries: new THREE.Group() };
  assert.deepEqual(scene.libraryMesh.userData.siteIds.toSorted(), ["rainbow-library", "yega-library"]);
  for (const id of scene.libraryMesh.userData.siteIds) {
    const p = scene.siteRecords.find(r => r.props.id === id).props;
    camera.position.set(p.drawX, 350, p.drawZ);
    camera.lookAt(p.drawX, 0, p.drawZ);
    camera.updateMatrixWorld();
    for (const buildings of [false, true]) for (const libraries of [false, true]) {
      const result = click(camera, pointer, groups, { layersRef: { current: { buildings, libraries } } });
      assert.equal(result, libraries ? "/#site-" + id : undefined);
    }
  }
});

for (const [id, kind, model, rear] of [
  ["오산원일중학교", "civic", "school", "이마트 오산점"],
  ["A2120560", "clinics", "clinic", "벤 동물병원"],
]) {
  test("비스듬한 시점에서 뒤쪽 " + rear + " 대신 앞쪽 " + id + " 선택", () => {
    const records = kind === "civic" ? civic.filter(r => r.props.kind === model) : placeRecords[kind];
    const mesh = markers(records, model);
    const groups = { buildings: new THREE.Group(), [kind]: new THREE.Group().add(mesh) };
    const index = records.findIndex(r => r.props.id === id);
    const r = records[index];
    const camera = new THREE.PerspectiveCamera(38, 1.6, 2, 40000);
    placeMapCamera(camera, new THREE.Vector3(r.x, r.y, r.z),
      { radius: 400, theta: -.42, phi: 1.25 }, terrain, projector);
    const matrix = new THREE.Matrix4();
    mesh.getMatrixAt(index, matrix);
    const center = new THREE.Box3().setFromBufferAttribute(mesh.geometry.attributes.position)
      .applyMatrix4(matrix).getCenter(new THREE.Vector3()).project(camera);
    const pointer = new THREE.Vector2(center.x, center.y);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(pointer, camera);
    const front = ray.intersectObject(mesh, false)[0];
    const back = ray.intersectObjects(scene.models, false)[0];
    assert.equal(front.instanceId, index);
    assert.ok(front.distance < back.distance);
    assert.equal(click(camera, pointer, groups), id);
    mesh.visible = false;
    const site = scene.siteRecords.find(item => item.props.name === rear);
    assert.equal(click(camera, pointer, groups), "/#site-" + site.props.id);
  });
}

test("두 번째 배치의 마을버스와 마감 임박 병원도 실제 인덱스로 선택", () => {
  const camera = new THREE.PerspectiveCamera(38, 1, 2, 40000);
  camera.position.z = 150;
  camera.updateMatrixWorld();
  const batch = (id, x, z) => markers([{ y: -10, props: { id, radius: 13, drawX: x, drawZ: z, layoutScale: 1 } }], "clinic");
  const groups = {
    buses: new THREE.Group().add(batch("city", 80, 20), batch("village", 0, 0)),
    clinics: new THREE.Group().add(batch("open", 80, 10), batch("closing", 0, 50)),
  };
  const overrides = {
    busRecords: groups.buses.children.flatMap(m => m.userData.records),
    placeRecords: { clinics: groups.clinics.children.flatMap(m => m.userData.records) },
  };
  assert.equal(click(camera, new THREE.Vector2(), groups, overrides), "closing");
  groups.clinics.visible = false;
  assert.equal(click(camera, new THREE.Vector2(), groups, overrides), "village");
});

test("축소 시 숨긴 의료시설 아래 10층·4층 건물의 원래 삼각형과 선택 ID 복구", async () => {
  const { hostBuildingMask } = await import("../src/lib/map/host-buildings.ts");
  const { buildBuildings } = await import("../src/lib/map/meshes.ts");
  const collection = read("buildings.geojson");
  collection.features = collection.features.filter(f => [
    "f2cb3c88-e626-41e7-a983-b0ddfb935ce6", "fd3956b8-f9f1-4ec1-a493-e15ea232d94a",
  ].includes(f.properties.id));
  assert.equal(collection.features.length, 2);
  const { geometry, pick, records } = buildBuildings(collection, terrain, projector);
  const buildings = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const positions = geometry.getAttribute("position").array;
  const original = positions.slice();
  const groups = { buildings, clinics: new THREE.Group(), pharmacies: new THREE.Group(), libraries: new THREE.Group() };
  const layersRef = { current: { buildings: true, clinics: true, pharmacies: true, libraries: true, civic: true } };
  let updates = 0, groveUpdates = 0;
  const mask = hostBuildingMask(geometry, pick);
  const snippet = source.slice(source.indexOf("function syncExtras("), source.indexOf("const markerButtons ="));
  const sync = runInNewContext(ts.transpileModule("(" + snippet + ")", {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    THREE, groups, layersRef, terrainGrid: terrain, projector, markersRef: { current: [] },
    lastLayoutNear: undefined, lastMarkers: undefined, lastPlaces: undefined, lastVariant: "", lastLayers: undefined,
    lastSiteMinute: -1, drawnPlaces: [], variantRef: { current: "city" }, extras: new Map(),
    scenery: { siteRecords: structuredClone(scene.siteRecords), syncSites() {},
      reserveGroves(batch) { groveUpdates++; scene.reserveGroves(batch); },
    }, facilityById: new Map(),
    civicRecords: structuredClone(civic), placeLayers, placeRecords: structuredClone(placeRecords),
    layoutFacilities, drapeFacilities, maskHosts(batch) { updates++; mask(batch); },
  });
  const camera = new THREE.PerspectiveCamera(38, 1, 2, 40000);
  const points = records.map((_, id) => {
    // Aim at the centre of a real roof triangle, independent of camera bearing.
    const face = pick.findIndex((value, i) => {
      if (value !== id) return false;
      const j = i * 9;
      return positions[j+1] === positions[j+4] && positions[j+1] === positions[j+7];
    });
    assert.ok(face >= 0);
    const centre = axis => [0, 3, 6].reduce((n, k) => n + original[face * 9 + k + axis], 0) / 3;
    return [centre(0), centre(2)];
  });
  const selected = ([x,z]) => {
    camera.position.set(x, 1800, z);
    camera.lookAt(x, 0, z);
    camera.updateMatrixWorld();
    let selected;
    click(camera, new THREE.Vector2(), groups, {
      buildings, buildingPick: pick, buildingRecords: records, scenery: null,
      showBuilding(r) { selected = r.rg_fl; },
    });
    return selected;
  };
  for (const near of [false, true, false, true, false]) {
    sync(near);
    sync(near);
    assert.equal(groups.clinics.visible, near);
    assert.equal(groups.pharmacies.visible, near);
    assert.equal(groups.libraries.visible, true);
    assert.deepEqual(points.map(selected), records.map(r => near ? undefined : r.rg_fl));
    if (!near) assert.deepEqual(positions, original);
  }
  assert.equal(groveUpdates, 5, "나무 가림은 시설이 바뀔 때만 갱신");
  assert.equal(updates, 5, "마스크는 줌 경계가 바뀔 때만 갱신");
  layersRef.current = { ...layersRef.current, clinics: false, pharmacies: false };
  sync(true);
  assert.deepEqual(positions, original);
  geometry.dispose();
  buildings.material.dispose();
});
