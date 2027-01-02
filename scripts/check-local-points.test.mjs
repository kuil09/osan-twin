// node --experimental-strip-types --test scripts/check-local-points.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import * as THREE from "three";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(id, ctx, next) {
    if (!ctx.parentURL?.startsWith(src.href) || !(id.startsWith("@/") || id.startsWith("."))) return next(id, ctx);
    const url = id.startsWith("@/") ? new URL(id.slice(2), src) : new URL(id, ctx.parentURL);
    if (url.pathname.endsWith(".json")) return { url: url.href, shortCircuit: true, importAttributes: { type: "json" } };
    return next(url.href + ".ts", ctx);
  },
});
const { localGround } = await import("../src/lib/map/local-points.ts");
const { makeProjector, makeTerrainSurface } = await import("../src/lib/map/project.ts");
const { hostBuildingMask } = await import("../src/lib/map/host-buildings.ts");
const { buildRoads, buildBuildings } = await import("../src/lib/map/meshes.ts");
const { roadSurface } = await import("../src/lib/map/bus-ground.ts");

const read = path => JSON.parse(readFileSync(new URL("../" + path, import.meta.url)));
const grid = {
  rows: 2, cols: 2, values_dm: [60, 60, 60, 60],
  bounds: { west: 127, east: 127.01, south: 37.1, north: 37.11 },
};
const project = makeProjector(grid.bounds);
const origin = { lon: project.lon0, lat: project.lat0 };
const down = new THREE.Vector3(0, -1, 0);

function dispose(group) {
  group.removeFromParent();
  group.children.forEach(mesh => {
    mesh.dispose();
    mesh.geometry.dispose();
    mesh.material.dispose();
  });
}

function matrixAt(mesh, index) {
  const m = new THREE.Matrix4();
  mesh.getMatrixAt(index, m);
  return m;
}

function rayAt(objects, x, z) {
  const ray = new THREE.Raycaster(new THREE.Vector3(x, 1000, z), down);
  return ray.intersectObjects(objects, false)[0];
}

test("도로면과 노면 색선을 피하고 도로 각도를 따르는 짧은 대기면", t => {
  const marker = Object.freeze({ id: "pad", service: "yellow", ...origin, roadAngle: Math.PI / 2 });
  const group = localGround([marker], marker.id, grid, project, () => 17);
  t.after(() => dispose(group));
  const pad = group.getObjectByName("local-yellow");
  const rim = group.getObjectByName("local-selected");
  const m = matrixAt(pad, 0);
  const longEdge = new THREE.Vector3(1, 0, 0).transformDirection(m);
  assert.ok(longEdge.z < -.9999);
  const bounds = new THREE.Box3().setFromObject(pad);
  assert.ok(bounds.min.y > 17.35 && bounds.max.y < 18);
  assert.ok(bounds.max.x < 2 && bounds.max.z < 3);
  const stud = new THREE.Vector3(1.85, 0, .42).applyMatrix4(m);
  const hit = rayAt(group.children, stud.x, stud.z);
  assert.equal(hit.object, pad);
  assert.equal(hit.object.userData.markers[hit.instanceId], marker);
  assert.ok(hit.point.y > rayAt(group.children, 0, 0).point.y);
  const selected = rayAt(group.children, 4.52, 0);
  assert.equal(selected.object, rim);
  assert.equal(selected.object.userData.markers[selected.instanceId], marker);
  assert.equal(rayAt(group.children, 8, 0), undefined);
});

test("굴곡이 있는 경사면에서 대기 공간을 삼각형 지면 위에 놓는다", t=>{
  const ridge={...grid,values_dm:[0,120,120,0]};
  const value=makeTerrainSurface(ridge,project);
  assert.ok(Math.abs(value(0,0)-12)<1e-8);
  const point={ id:"ridge",service:"yellow",...origin };
  const pad=localGround([point],undefined,ridge,project);
  t.after(()=>dispose(pad));
  const hit=rayAt(pad.children,0,0);
  assert.ok(hit.point.y>12.35 && hit.point.y<13);
});

test("경사는 따르되 교량 끝에서 표식을 세우거나 지형 밖 입력을 되살리지 않는다", t => {
  const p = Object.freeze({ id: "a", service: "grit", ...origin });
  const bad = [{ ...p, lon: 130 }, { ...p, lat: NaN }, { ...p, lon: null }];
  const slope = localGround([...bad, p], undefined, grid, project, (x, z, y) => y + 4 + .1 * x);
  const edge = localGround([p], "other", grid, project, x => x < -.5 ? 8 : 24);
  const fallback = localGround([p], undefined, grid, project, () => NaN);
  t.after(() => [slope, edge, fallback].forEach(dispose));
  assert.equal(slope.children.length, 1);
  assert.deepEqual(slope.children[0].userData.markers, [p]);
  const up = new THREE.Vector3(0, 1, 0);
  assert.ok(up.clone().transformDirection(matrixAt(slope.children[0], 0)).x < -.09);
  assert.ok(up.clone().transformDirection(matrixAt(edge.children[0], 0)).y > .999);
  assert.ok(new THREE.Vector3().setFromMatrixPosition(matrixAt(fallback.children[0], 0)).y > 6.35);
  assert.equal(localGround(bad, undefined, grid, project).children.length, 0);
  assert.equal(localGround([], p.id, grid, project).children.length, 0);
});

test("건물 아래의 생활시설 표시가 건물 앞에 그려지거나 먼저 선택되지 않는다", t => {
  const p = { id: "location", service: "care", ...origin };
  const group = localGround([p], p.id, grid, project);
  const roof = new THREE.Mesh(new THREE.BoxGeometry(12, 10, 12), new THREE.MeshBasicMaterial());
  roof.position.set(0, 11, 0);
  roof.updateMatrixWorld();
  t.after(() => { dispose(group); roof.geometry.dispose(); roof.material.dispose(); });
  assert.ok(group.children.every(m => m.material.depthTest && m.material.depthWrite && !m.material.transparent));
  assert.equal(rayAt(group.children, 0, 0).object.userData.markers[0], p);
  for (const x of [0, 2.5, 4.52]) assert.equal(rayAt([...group.children, roof], x, 0).object, roof);
});

test("공용 표식은 서로 떨어진 각 지점을 개별 선택하고 레이어 교체 시 모두 정리된다", () => {
  for (const service of ["kiosk", "shelter", "care", "inspection", "charger"]) {
    const points = [0, 1, 2].map(i => Object.freeze({ id: service + i, service, ...origin, lon: origin.lon + i * .0002 }));
    const group = localGround(points, points[1].id, grid, project);
    const released = new Set();
    for (const mesh of group.children) {
      for (const part of [mesh, mesh.material, mesh.geometry]) {
        part.addEventListener("dispose", () => released.add(part));
      }
    }
    assert.equal(group.children.length, 2);
    const ring = group.getObjectByName("local-ring");
    assert.equal(ring.count, points.length);
    points.forEach((p, i) => {
      const { x, z } = project.xz(p.lon, p.lat);
      const hit = rayAt(group.children, x + .05, z);
      assert.equal(hit.object, ring);
      assert.equal(hit.instanceId, i);
      assert.equal(hit.object.userData.markers[hit.instanceId], p);
      assert.equal(rayAt(group.children, x + 1.5, z), undefined);
      assert.equal(rayAt(group.children, x + 4.52, z)?.object.name, i === 1 ? "local-selected" : undefined);
    });
    dispose(group);
    assert.equal(released.size, 6);
  }
});

test("완전히 같은 좌표는 선택한 한 곳으로 표시하고 가까운 별도 지점은 옮기지 않는다", t => {
  const nearby = project.lonLat(.815, 0);
  const a = { service: "grit", ...origin, id: "a" };
  const b = { ...a, id: "b" };
  const c = { ...a, id: "c", lon: nearby[0], lat: nearby[1] };
  const group = localGround([a, b, c], b.id, grid, project);
  t.after(() => dispose(group));
  const model = group.getObjectByName("local-grit");
  assert.equal(model.count, 2);
  assert.equal(model.userData.markers[0], b);
  assert.equal(model.userData.markers[1], c);
  assert.ok(Math.abs(matrixAt(model, 1).elements[12] - .815) < 1e-6);
  for (const [x, p] of [[0, b], [.815, c]]) {
    const hit = rayAt(group.children, x, 0);
    assert.equal(hit.object.userData.markers[hit.instanceId], p);
  }
  assert.equal(rayAt(group.children, .407, 0), undefined);
});

test("부산동 622에는 1m 안의 두 제설함 등록 지점만 따로 읽을 수 있는 이름표를 붙인다", async t => {
  const { serviceGroups, findService } = await import("../src/lib/local-services/catalog.ts");
  const street = read("src/lib/local-services/street.json");
  const rows = street.grit.map(row => Object.freeze({ ...row, service:"grit" }));
  const groups = serviceGroups(rows, {kind:"grit"});
  const bins = rows.filter(row=>row.address==="경기도 오산시 부산동 622").sort((a,b)=>a.lon-b.lon);
  assert.equal(bins.length, 2);
  const paired = groups=>groups.flatMap(g=>g.markers).filter(m=>m.gritPair);
  const markers = paired(groups);
  assert.deepEqual(markers.map(m=>[m.id,m.gritPair]),[[bins[0].id,"A"],[bins[1].id,"B"]]);
  const reversed = serviceGroups([...rows].reverse(),{kind:"grit",query:"부산동 622"},bins[1]);
  for (const [i, m] of markers.entries()) {
    const row = bins[i], title = row.name+" · 등록 지점 "+m.gritPair;
    assert.deepEqual([m.id,m.label,m.lat,m.lon], [row.id,row.name,row.lat,row.lon]);
    assert.equal(m.lines,undefined);
    for (const result of [groups,reversed]) {
      const match=findService(result,m.id);
      assert.equal(match.title,title);
      assert.equal(match.items[0],row);
      assert.equal(match.items[0].count,1);
      assert.equal(match.markers[0].gritPair,m.gritPair);
    }
  }
  const [a,b]=bins;
  const filtered=serviceGroups([a,{...b,detail:"한 곳만 검색"}],{kind:"grit",query:"한 곳만 검색"});
  assert.equal(filtered.length,1);
  assert.equal(filtered[0].markers[0].gritPair,"B");
  for(const change of [{service:"care"},{name:"다른 곳"},{address:""},{address:"다른 주소"},{lon:null},
    {lon:a.lon,lat:a.lat+1.001*180/(6371000*Math.PI)}]) {
    assert.equal(paired(serviceGroups([a,{...b,...change}],{kind:"grit"})).length,0);
  }
  assert.equal(paired(serviceGroups([a,b,{...b,id:"third"}],{kind:"grit"})).length,0);
  const terrain=read("data/terrain.json"), projector=makeProjector(terrain.bounds);
  for (const selected of markers) {
    const group=localGround(markers,selected.id,terrain,projector);
    t.after(()=>dispose(group));
    const bins=group.getObjectByName("local-grit");
    assert.equal(bins.count,2);
    assert.equal(group.getObjectByName("local-selected").userData.markers[0],selected);
    for (const m of markers) {
      const { x,z }=projector.xz(m.lon,m.lat);
      const hit=rayAt(group.children,x,z);
      assert.equal(hit.object.userData.markers[hit.instanceId],m);
    }
  }
});

test("오산의 결빙 지점·제설함·옐로카펫은 위치 수와 무관하게 종류별 최대 두 번에 그린다", t => {
  const terrain = read("data/terrain.json"), projector = makeProjector(terrain.bounds);
  const { roads, rails, traffic } = buildRoads(read("data/roads.geojson"), terrain, projector);
  t.after(() => { roads.dispose(); rails.dispose(); traffic.dispose(); });
  const surface = roadSurface(roads);
  const street = read("src/lib/local-services/street.json");
  const surfaceOfTerrain = makeTerrainSurface(terrain,projector);
  const sets = { ice: street.ice.flatMap(s => s.points), grit: street.grit, yellow: street.yellow };
  for (const [service, rows] of Object.entries(sets)) {
    const points = rows.map(row => Object.freeze({ ...row, service }));
    const group = localGround(points, points.at(-1).id, terrain, projector, surface);
    t.after(() => dispose(group));
    assert.equal(group.children.length, 2);
    for (const mesh of group.children) {
      assert.ok(mesh.isInstancedMesh && !Array.isArray(mesh.material));
      const geom = mesh.geometry;
      assert.ok(geom.index.count / 3 < 1600);
      assert.equal(geom.groups.length, 0);
      assert.equal(mesh.userData.markers.length, mesh.count);
      for (const key of ["position", "normal", "color"]) assert.ok(geom.attributes[key].array.every(Number.isFinite));
    }
    const model = group.getObjectByName("local-" + service);
    const active = group.getObjectByName("local-selected");
    assert.equal(model.count, points.length);
    assert.equal(active.count, 1);
    assert.equal(active.userData.markers[0], points.at(-1));
    let onRoad = 0;
    points.forEach((p, i) => {
      assert.equal(model.userData.markers[i], p);
      const { x, z } = projector.xz(p.lon, p.lat);
      const ground = surfaceOfTerrain(x,z);
      const y = surface(x, z, ground);
      if (y > ground) onRoad++;
      const drawn = new THREE.Vector3().setFromMatrixPosition(matrixAt(model, i));
      if (service==="yellow") {
        assert.ok(Math.hypot(drawn.x-x,drawn.z-z)<.001);
        assert.ok(drawn.y>=y+.479 && drawn.y<y+5);
        // Sample the physical mat, including corners over a kerb. Every
        // contact must clear both the rendered terrain and traffic paint.
        const transform=matrixAt(model,i);
        for (const a of [-2.74,0,2.74]) for (const b of [-1.6,0,1.6]) {
          const spot=new THREE.Vector3(a,0,b).applyMatrix4(transform);
          const floor=surfaceOfTerrain(spot.x,spot.z);
          assert.ok(spot.y>surface(spot.x,spot.z,floor)+.35,p.name);
        }
      } else assert.ok(drawn.distanceTo(new THREE.Vector3(x, y + .48, z)) < .001);
      const hit = rayAt([model], x + .05, z);
      assert.equal(hit.object.userData.markers[hit.instanceId], p);
    });
    t.diagnostic(service + " " + points.length + " 지점, 도로면 보정 " + onRoad);
  }
});

test("지붕 경사·옥탑과 빈 외곽을 구별하고, 가리거나 절단한 건물 상태를 따른다", t => {
  const tri = new THREE.BufferGeometry();
  tri.setAttribute("position", new THREE.Float32BufferAttribute([
    0, 12, 0,   0, 16, 8,   8, 12, 0,
    0, 22, 0,   0, 22, 1,   1, 22, 0,
    0, 10, 0,   0, 10, 8,   8, 10, 0,
  ], 3));
  const mask = hostBuildingMask(tri, new Uint32Array([1, 1, 1]));
  t.after(() => { tri.dispose(); mask.remainder.geometry.dispose(); });
  assert.equal(mask.roofAt(1, 4), 14);
  assert.equal(mask.roofAt(.25, .25), 22);
  assert.equal(mask.roofAt(6, 6), undefined);
  assert.equal(mask.roofAt(300, 300), undefined);
  assert.equal(mask.roofAt(NaN, 0), undefined);

  const box = new THREE.BoxGeometry(20, 8, 20).translate(0, 10, 0);
  const geom = box.toNonIndexed();
  box.dispose();
  const count = geom.getAttribute("position").count;
  geom.setAttribute("color", new THREE.Float32BufferAttribute(new Float32Array(count * 3).fill(.75), 3));
  const host = hostBuildingMask(geom, new Uint32Array(count / 3));
  t.after(() => { geom.dispose(); host.remainder.geometry.dispose(); });
  const original = geom.getAttribute("position").array.slice();
  assert.equal(host.roofAt(9, 0), 14);
  host([{ x: 12, y: 6, z: 0, props: {kind: "grocery", radius: 4, halfDepth: 3, modelBottom: 0, modelTop: 15} }]);
  assert.ok(host.remainder.visible);
  assert.equal(host.roofAt(9, 0), undefined);
  assert.equal(host.roofAt(0, 0), 14);
  host([{ x: 0, y: 6, z: 0, props: {kind: "clinic"} }]);
  assert.equal(host.roofAt(0, 0), undefined);
  assert.ok(host.coversPoint(0, 0));
  host([]);
  assert.equal(host.roofAt(9, 0), 14);
  assert.deepEqual(geom.getAttribute("position").array, original);
});

test("실내 5종만 지붕 높이에 평평하게 놓고 결빙·제설함·옐로카펫은 도로 높이를 유지한다", t => {
  const slope = x => 9 + .1 * x;
  const draw = (service, roof) => {
    const point = { id: service, ...origin, service };
    const g = localGround([point], point.id, grid, project, slope, roof);
    t.after(() => dispose(g));
    return matrixAt(g.children[0], 0);
  };
  for (const kind of ["kiosk", "shelter", "care", "inspection", "charger"]) {
    const matrix = draw(kind, () => 28);
    assert.ok(Math.abs(matrix.elements[13] - 28.28) < .001);
    assert.equal(new THREE.Vector3(0, 1, 0).transformDirection(matrix).y, 1);
    assert.ok(matrix.getMaxScaleOnAxis() > 1 && matrix.getMaxScaleOnAxis() < 1.4);
    for (const invalid of [undefined, NaN, Infinity, 7]) {
      assert.deepEqual(draw(kind, () => invalid), draw(kind, undefined));
    }
  }
  for (const kind of ["ice", "grit", "yellow"]) {
    assert.deepEqual(draw(kind, () => assert.fail("도로시설은 건물 높이를 조회하지 않음")), draw(kind, undefined));
  }
});

test("근로자종합복지관 민원발급기와 각 발급기 위치를 실제 건물 지붕에 대조한다", t => {
  const terrain = read("data/terrain.json"), projector = makeProjector(terrain.bounds);
  const { geometry, pick } = buildBuildings(read("data/buildings.geojson"), terrain, projector);
  const stock = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));
  const mask = hostBuildingMask(geometry, pick);
  const rows = read("src/lib/local-services/civic.json").kiosks.filter(p => p.lat != null && p.lon != null);
  const points = rows.map(({ id, lat, lon }) => ({ id, lat, lon, service: "kiosk" }));
  const selected = rows.find(row => row.name === "근로자종합복지관").id;
  const tagLayer = localGround(points, selected, terrain, projector, undefined, mask.roofAt);
  t.after(() => {
    dispose(tagLayer); stock.geometry.dispose(); stock.material.dispose(); mask.remainder.geometry.dispose();
  });
  let matched = 0;
  const tags = tagLayer.getObjectByName("local-ring");
  assert.ok(tags.count > 0);
  const floor = makeTerrainSurface(terrain,projector);
  tags.userData.markers.forEach((marker, i) => {
    const { x, z } = projector.xz(marker.lon, marker.lat);
    const roof = mask.roofAt(x, z);
    const roofRay = rayAt([stock], x, z);
    if (roofRay) {
      matched++;
      assert.ok(Math.abs(roof - roofRay.point.y) < 1e-4);
    } else {
      assert.equal(roof, undefined);
    }
    const ground = floor(x,z);
    const y = roof > ground + .2 ? roof + .28 : ground + .48;
    const drawn = new THREE.Vector3().setFromMatrixPosition(matrixAt(tags, i));
    assert.ok(drawn.distanceTo(new THREE.Vector3(x, y, z)) < .001);
    if (marker.id !== selected) return;
    assert.ok(roof > ground);
    const hit = rayAt([stock, ...tagLayer.children], x, z);
    assert.equal(hit.object, tags);
    assert.equal(hit.object.userData.markers[hit.instanceId], marker);
    assert.ok(hit.point.y > roof);
    for (const angle of [0, Math.PI / 2, Math.PI]) {
      const eye = new THREE.Vector3(120 * Math.cos(angle), 125, 120 * Math.sin(angle)).add(drawn);
      const ray = new THREE.Raycaster(eye, drawn.clone().sub(eye).normalize());
      const front = ray.intersectObjects([stock, ...tagLayer.children], false)[0];
      assert.equal(front.object.name, "local-ring");
      assert.equal(front.object.userData.markers[front.instanceId], marker);
    }
    // The ring is still a small marker with the underlying roof exposed.
    assert.equal(rayAt([stock, ...tagLayer.children], x + 1.8, z).object, stock);
    assert.equal(rayAt([stock, ...tagLayer.children], x + 7, z).object, stock);
    t.diagnostic("근로자종합복지관 건물 높이 보정 " + (roof - ground).toFixed(2) + " m");
  });
  assert.equal(tagLayer.getObjectByName("local-selected").userData.markers[0].id, selected);
  t.diagnostic("민원발급기 " + tags.count + "개 지점 중 일반 건물 지붕과 일치 " + matched);
});
