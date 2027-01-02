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
const { placeMapCamera, fitMartCamera } = await import("../src/lib/map/camera.ts");
const { sampleTerrain } = await import("../src/lib/map/project.ts");
const { layoutFacilities } = await import("../src/lib/map/facility-layout.ts");
const { hostBuildingMask } = await import("../src/lib/map/host-buildings.ts");
const { createProjector, markersFromPoints, buildBuildings } = await import("../src/lib/map/meshes.ts");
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
    const buildings = sites.filter(s => !s.daiso?.hostId);
    const tenants = sites.filter(s => s.daiso?.hostId);
    assert.deepEqual(tenants.map(s=>s.id).sort(),["daiso-homeplus","daiso-nongmin"]);
    for (const t of tenants) assert.equal(scene.siteRecords.filter(r=>r.props.id===t.daiso.hostId).length,1,t.name);
    const expected = [...buildings.map(s => s.id), ...points.map(p => p.props.id)];
    const actual = records.map(r => r.props.id);
    layoutFacilities(records);
    drapeFacilities(records, terrain, projector);
    for (const { x, y, z, props } of records) {
      const from = sampleTerrain(terrain, ...projector.lonLat(x, z));
      const to = sampleTerrain(terrain, ...projector.lonLat(props.drawX, props.drawZ));
      assert.ok(Math.abs(((props.drawY ?? y) - to) - (y - from)) < 1e-6, props.name);
    }
    scene.syncSites(new Date("2026-12-31T12:00:00+09:00"));
    const landmarks = markerMeshes(markers, mobile);
    const { boxes, parts } = measure([...scene.models, ...landmarks]);
    checkMartFrames(scene,mobile,landmarks);
    checkGroves(scene,records,boxes,mobile,t);
    checkSiteView(scene,boxes,mobile,t);
    checkStoreCuts(records, boxes, t);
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
    assert.deepEqual(pins.map(p => p.name).sort(), buildings.map(s => s.name).sort());
    const moved = records.filter(r => r.props.drawY != null && r.y !== r.props.drawY);
    assert.ok(moved.length);
    for (const r of moved) Object.assign(r.props, { drawX: r.x, drawZ: r.z });
    drapeFacilities(moved, terrain, projector);
    for (const r of moved) assert.equal(r.props.drawY, r.y);
  });
}


function checkGroves(scene, records, facilities, mobile, t) {
  const width=mobile?390:1280, height=mobile?788:735;
  const entire=new THREE.OrthographicCamera(-20000,20000,20000,-20000,1,50000);
  entire.position.set(0,20000,0);
  entire.up.set(0,0,-1);
  entire.lookAt(0,0,0);
  entire.updateMatrixWorld();

  // A tree is identified by its full transform and tint, not its index in
  // a compacted buffer. Include rotated crowns, not just trunk centres.
  const readTrees=()=>{
    const trees=new Map(), matrix=new THREE.Matrix4(), color=new THREE.Color();
    for(const mesh of scene.groves){
      for(let i=0;i<mesh.count;i++){
        mesh.getMatrixAt(i,matrix);
        mesh.getColorAt(i,color);
        const key=[mesh.name,...matrix.elements,...color.toArray()].join(",");
        assert.ok(!trees.has(key));
        trees.set(key,mesh.geometry.boundingBox.clone().applyMatrix4(matrix));
      }
    }
    return trees;
  };
  const original=readTrees();
  const collisions=trees=>{
    const pairs=[];
    for(const tree of trees.values()) for(const [id,box] of facilities) {
      if(tree.intersectsBox(box)) pairs.push(id);
    }
    return pairs;
  };
  const versions=()=>scene.groves.map(m=>[m.instanceMatrix.version,m.instanceColor.version]);
  scene.reserveGroves(records);
  scene.syncGroves(entire,height,20000);
  const unblocked=readTrees();
  const before=collisions(original), after=collisions(unblocked);
  assert.deepEqual(after,[]);
  assert.ok(unblocked.size > original.size*.95);
  t.diagnostic(`숲 ${original.size} → ${unblocked.size}, 시설 경계 겹침 ${before.length} → ${after.length}`);

  const camera=new THREE.PerspectiveCamera(38,width/height,2,40000);
  const {x,z}=projector.xz(127.07219722,37.13439722);
  const target=new THREE.Vector3(x,0,z);
  const clip=new THREE.Frustum(), pv=new THREE.Matrix4();
  const lod=new Set();
  for(const [radius,theta] of [[180,-.42],[595,-.42],[mobile?920:1280,-.42],
    [mobile?4100:5400,-.42],[16000,-.42],[595,1.8],[595,-.42]]){
    const orbit={radius,theta,phi:mobile ? .9 : .98};
    if (theta>0) camera.setViewOffset(width,height,mobile ? 0 : 180,mobile ? 120 : 0,width,height);
    else camera.clearViewOffset();
    placeMapCamera(camera,target,orbit,terrain,projector);
    clip.setFromProjectionMatrix(pv.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    const expected=new Set([...unblocked].filter(([,box])=>clip.intersectsBox(box)).map(([key])=>key));
    scene.syncGroves(camera,height,radius);
    assert.deepEqual(new Set(readTrees().keys()),expected);
    const version=versions();
    scene.syncGroves(camera,height,radius);
    assert.deepEqual(versions(),version,"같은 카메라에서는 버퍼 재업로드 금지");
    const total=scene.groves.reduce((n,m)=>n+m.instanceMatrix.count*m.geometry.drawRange.count/3,0);
    const visible=scene.groves.reduce((n,m)=>n+m.count*m.geometry.drawRange.count/3,0);
    lod.add(total);
    if(radius<=1280) assert.ok(visible<total*.2);
    t.diagnostic(`반경 ${radius} · 가시 나무 ${expected.size} · 삼각형 ${total} → ${visible}`);
  }
  assert.equal(lod.size,3);
  // Switching off obstacles restores every original transform, including
  // after an empty frustum, without a camera movement to force refresh.
  scene.syncGroves(entire,height,20000);
  scene.reserveGroves([]);
  scene.syncGroves(entire,height,20000);
  assert.deepEqual(new Set(readTrees().keys()),new Set(original.keys()));
  scene.reserveGroves(records);
  scene.syncGroves(entire,height,20000);
  assert.deepEqual(new Set(readTrees().keys()),new Set(unblocked.keys()));
}

function checkMartFrames(scene, mobile, landmarks) {
  const stores = scene.siteRecords.filter(r => r.props.kind === "mart");
  assert.equal(stores.length,3);
  // Use the real instance layout and the original, unshifted preview target.
  // Both axes must fit above a phone sheet and left of a desktop sheet.
  const [w,h,freeW,freeH] = mobile ? [320,504,320,173] : [1280,744,810,744];
  for (const {x,y,z,props} of stores) {
    for (const [theta,phi] of [[-.42,.74],[.72,.39],[Math.PI,1.12],[0,1.25]]) {
      const camera = new THREE.PerspectiveCamera(38,w/h,2,40000);
      camera.setViewOffset(w,h,(w-freeW)/2,(h-freeH)/2,w,h);
      const orbit = {theta,phi,radius:180};
      const target = new THREE.Vector3(x,0,z);
      const place = () => placeMapCamera(camera,target,orbit,terrain,projector);
      place();
      fitMartCamera(camera,orbit,{name:props.name,width:freeW,height:freeH},scene.martBounds,place);
      const {left,right,top,bottom} = scene.martBounds(props.name,camera,w,h);
      assert.ok(right>left && bottom>top);
      assert.ok(left>0 && right<freeW && top>55 && bottom<freeH,
        JSON.stringify({name:props.name,theta,phi,left,right,top,bottom}));
      assert.equal(x,target.x);
      assert.equal(z,target.z);
      // At street level the flag on the neighbouring school used to cover
      // the trolley. Cast through both front wheels, stopping at the roof.
      if (props.id==="emart-osan" && theta===0) {
        for (const wheelX of [-18,28]) {
          const wheel = new THREE.Vector3(wheelX,90.5,27).multiplyScalar(.30*props.layoutScale)
            .add(new THREE.Vector3(props.drawX,props.drawY??y,props.drawZ));
          const direction = wheel.sub(camera.position);
          const ray = new THREE.Raycaster(camera.position,direction.clone().normalize(),0,direction.length());
          const hit = ray.intersectObjects(landmarks,false)[0];
          assert.ok(!hit,hit && hit.object.userData.siteIds[hit.instanceId]+" 카트 가림");
        }
      }
    }
  }
}

function checkStoreCuts(records, boxes, t) {
  const stores = records.filter(r => ["grocery","mart","daiso"].includes(r.props.kind));
  const built = buildBuildings(read("buildings.geojson"),terrain,projector);
  const positions = built.geometry.attributes.position;
  const original = positions.array.slice();
  const mask = hostBuildingMask(built.geometry,built.pick);
  const rem = mask.remainder;
  // Compare with centre-only masking on exactly the same projected scene.
  const hosts = records.map(r => ({...r, props:{...r.props,modelTop:undefined}}));
  mask(hosts);
  const baseline = positions.array.slice();
  const tri = new THREE.Triangle();
  const bounds = stores.map(s => boxes.get(s.props.id));
  const area = new Map(), retained = new Map();
  const affected = new Set();
  function inspect(attr,pick,before) {
    const pairs = new Set();
    for (let i=0; i<attr.count; i+=3) {
      tri.a.fromBufferAttribute(attr,i); tri.b.fromBufferAttribute(attr,i+1); tri.c.fromBufferAttribute(attr,i+2);
      const {a,b,c} = tri;
      if (a.equals(b)) continue;
      const id = pick[i/3];
      const areas = before ? area : retained;
      const projection = Math.abs((b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x))/2;
      areas.set(id,(areas.get(id) ?? 0)+projection);
      for (const box of bounds) {
        if (a.x<box.min.x && b.x<box.min.x && c.x<box.min.x ||
            a.x>box.max.x && b.x>box.max.x && c.x>box.max.x) continue;
        if (!box.intersectsTriangle(tri)) continue;
        if (before) affected.add(id);
        pairs.add(stores[bounds.indexOf(box)].props.name+" #"+id);
      }
    }
    return [...pairs];
  }
  const before = inspect(positions,built.pick,true);
  assert.ok(before.some(name => name.startsWith("오색웰빙마트 ")), "관통 재현 데이터 점검");
  mask(records);
  assert.ok(rem.visible);
  assert.deepEqual(inspect(positions,built.pick,false),[]);
  assert.deepEqual(inspect(rem.geometry.attributes.position,rem.userData.buildingPick,false),[]);
  assert.deepEqual(new Set(rem.userData.buildingPick), affected);
  for (const [id,size] of area) {
    const left = retained.get(id);
    if (affected.has(id)) assert.ok(left>0 && left<size, "겹친 부분만 절단 #"+id);
    else assert.equal(left,size,"무관한 건물 유지 #"+id);
  }
  const saved = rem.geometry, version = positions.version;
  mask(records);
  assert.equal(rem.geometry,saved);
  assert.equal(positions.version,version);
  // Raycast each surviving roof. The largest face is stable even for narrow remnants.
  rem.material = new THREE.MeshBasicMaterial({side:THREE.DoubleSide});
  const part = rem.geometry.attributes.position;
  const targets = new Map();
  rem.userData.buildingPick.forEach((id,i) => {
    tri.a.fromBufferAttribute(part,i*3); tri.b.fromBufferAttribute(part,i*3+1); tri.c.fromBufferAttribute(part,i*3+2);
    const projected = tri.getArea()*Math.abs(tri.getNormal(new THREE.Vector3()).y);
    if (projected>(targets.get(id)?.area ?? 0)) targets.set(id,{area:projected,at:tri.getMidpoint(new THREE.Vector3())});
  });
  assert.equal(targets.size,affected.size);
  for (const [id,{at}] of targets) {
    at.y += 100;
    const hit = new THREE.Raycaster(at,new THREE.Vector3(0,-1,0)).intersectObject(rem,false)[0];
    assert.equal(rem.userData.buildingPick[hit.faceIndex],id);
  }
  const sum = table => [...affected].reduce((n,id)=>n+table.get(id),0);
  t.diagnostic("전용 매장 "+stores.length+"곳 · 주변 관통 "+before.length+"건 → 0건 · 인접 건물 "+affected.size+
    "동 지붕 투영면적 "+sum(area).toFixed(1)+" → "+sum(retained).toFixed(1)+"㎡ · 추가 삼각형 "+part.count/3);
  mask(hosts);
  assert.equal(rem.visible,false);
  assert.ok(positions.array.every((v,i)=>v===baseline[i]));
  mask([]);
  assert.ok(positions.array.every((v,i)=>v===original[i]));
  rem.geometry.dispose();
  rem.material.dispose();
  built.geometry.dispose();
}

function checkSiteView(scene, boxes, mobile, t) {
  const batches=scene.models.filter(m=>m.isInstancedMesh);
  const width=mobile?390:1280, height=mobile?788:735;
  const camera=new THREE.PerspectiveCamera(38,width/height,2,40000);
  const frustum=new THREE.Frustum(), matrix=new THREE.Matrix4();
  const snapshot=()=>{
    const out=new Map();
    for(const [batch,mesh] of batches.entries()){
      const ids=mesh.userData.siteIds;
      assert.equal(ids.length,mesh.count);
      for(const [i,id] of ids.entries()){
        const parts=out.get(id)??[];
        parts.push([batch,...mesh.instanceMatrix.array.subarray(i*16,i*16+16),
          ...mesh.instanceColor.array.subarray(i*3,i*3+3)]);
        out.set(id,parts);
      }
    }
    return out;
  };
  const versions=()=>batches.map(m=>[m.instanceMatrix.version,m.instanceColor.version]);
  const triangles=()=>batches.reduce((n,m)=>n+(m.geometry.index?.count??m.geometry.attributes.position.count)*m.count/3,0);
  const original=snapshot(), all=triangles();
  const {x,z}=projector.xz(127.07219722,37.13439722);
  const target=new THREE.Vector3(x,0,z);
  const validate=()=>{
    scene.syncSiteView(camera);
    frustum.setFromProjectionMatrix(matrix.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse));
    const seen=snapshot();
    for(const id of original.keys()) if(frustum.intersectsBox(boxes.get(id))){
      assert.ok(seen.has(id),"화면 경계에서 시설 누락 "+id);
    }
    for(const [id,parts] of seen) assert.deepEqual(parts,original.get(id),"배치 ID·행렬·시간별 색상 "+id);
    const before=versions();
    scene.syncSiteView(camera);
    assert.deepEqual(versions(),before);
  };

  for(const [radius,theta] of [[180,-.42],[mobile?920:1280,-.42],[4100,.35],[595,1.4]]){
    placeMapCamera(camera,target,{radius,theta,phi:mobile ? .9 : .98},terrain,projector);
    if (theta>1) camera.setViewOffset(width,height,mobile?0:154,mobile?110:0,width,height);
    validate();
    if(radius<=1280) assert.ok(triangles()<all*.35);
    t.diagnostic(`전용 시설 반경 ${radius} · 삼각형 ${all} → ${triangles()}`);
  }
  camera.clearViewOffset();
  const market=scene.siteRecords.find(item=>item.props.name==="오산오색시장");
  const bounds=boxes.get(market.props.id);
  bounds.getCenter(target);
  placeMapCamera(camera,target,{radius:360,theta:1.25,phi:.78},terrain,projector);
  validate();
  // A ray through a packed instance still resolves to its own site.
  const mesh=batches.find(m=>m.userData.siteIds.includes(market.props.id));
  const instance=mesh.userData.siteIds.indexOf(market.props.id);
  mesh.getMatrixAt(instance,matrix);
  const centre=new THREE.Vector3().setFromMatrixPosition(matrix);
  const ray=new THREE.Raycaster(centre.clone().add(new THREE.Vector3(0,200,0)),new THREE.Vector3(0,-1,0));
  const hits=ray.intersectObject(mesh,false);
  assert.ok(hits.some(hit=>mesh.userData.siteIds[hit.instanceId]===market.props.id));

  // Re-enter at night. Parts hidden during the clock change must receive
  // the same colours as when a fully visible city updates in place.
  const whole=new THREE.OrthographicCamera(-20000,20000,20000,-20000,1,50000);
  whole.position.set(0,20000,0);
  whole.up.set(0,0,-1);
  whole.lookAt(0,0,0);
  whole.updateMatrixWorld();
  const night=new Date("2026-12-31T02:00:00+09:00"), day=new Date("2026-12-31T12:00:00+09:00");
  scene.syncSites(night);
  scene.syncSiteView(whole);
  const returned=snapshot();
  scene.syncSites(day);
  assert.deepEqual(snapshot(),original);
  scene.syncSites(night);
  assert.deepEqual(snapshot(),returned);
  scene.syncSites(day);
}
