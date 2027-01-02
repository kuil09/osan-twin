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
function syncLayer(node) {
  if (ts.isFunctionDeclaration(node) && node.name?.text==="syncExtras") return node.getText(ast);
  return ts.forEachChild(node,syncLayer);
}
function picker(node,name) {
  if (ts.isVariableDeclaration(node) && node.name.getText(ast) === name &&
      node.initializer && ts.isArrowFunction(node.initializer)) return node.initializer.getText(ast);
  return ts.forEachChild(node, child=>picker(child,name));
}
const selection = ["markerSite","selectSite","selectMarker","selectDistrict"].map(name=>{
  const body=picker(ast,name);
  assert.ok(body,name);
  return "const "+name+"="+body+";";
});
const handler = picker(ast,"pick");
assert.ok(handler);
const js = ts.transpileModule([...selection,"("+handler+")"].join("\n"), { compilerOptions: { target: ts.ScriptTarget.ES2022 } }).outputText;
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
    scenery: scene, streetPads: undefined, localLayer: undefined, extras: new Map(), placeLayers, placeRecords, location, onMarkerRef: { current: null },
    gaugeMesh: null, gaugeDetail: null, routeLine: null,
    buildings: null, terrainGrid: null, setDetail: value => { result = value?.title; },
    showLiveDetail: record => { result = record.props.id; }, ...overrides,
  };
  runInNewContext(js, context)(overrides.tap ?? {});
  return location.href ?? result;
}

test("일반 지도의 노란 대기면을 선택하면 그 지점만 열리고 숨긴 대기면은 선택하지 않는다", async t=>{
  const {localGround}=await import("../src/lib/map/local-points.ts");
  const row=JSON.parse(readFileSync(new URL("lib/local-services/street.json",src),"utf8")).yellow
    .find(r=>r.address.endsWith("수청동 542"));
  const marker={...row,kind:"life",service:"yellow",label:row.name};
  const streetPads=localGround([marker],undefined,terrain,projector);
  t.after(()=>streetPads.children.forEach(mesh=>{mesh.dispose();mesh.geometry.dispose();mesh.material.dispose()}));
  const camera=new THREE.PerspectiveCamera(38,1,2,40000);
  const {x,z}=projector.xz(marker.lon,marker.lat);
  camera.position.set(x,350,z);
  camera.lookAt(x,0,z);
  camera.updateMatrixWorld();
  const received=[];
  const options={streetPads,scenery:null,variantRef:{current:"home"},onMarkerRef:{current:m=>received.push(m)}};
  click(camera,new THREE.Vector2(),{},options);
  assert.deepEqual(received,[marker]);
  streetPads.visible=false;
  click(camera,new THREE.Vector2(),{},options);
  assert.deepEqual(received,[marker]);
});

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
  const snippet = syncLayer(ast);
  const sync = runInNewContext(ts.transpileModule("(" + snippet + ")", {
    compilerOptions: { target: ts.ScriptTarget.ES2022 },
  }).outputText, {
    THREE, groups, layersRef, terrainGrid: terrain, projector, markersRef: { current: [] },
    localLayer: undefined, lastLocalId: undefined, lastSurface: undefined, surface: undefined,
    lastLayoutNear: undefined, lastMarkers: undefined, lastPlaces: undefined, lastVariant: "", lastLayers: undefined,
    lastSiteMinute: -1, drawnPlaces: [], variantRef: { current: "city" }, extras: new Map(), stopIds: new Set(), otherLabels: [],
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

test("전체 의료시설 중심 광선에서 전경 일반 건물·마트 절단면보다 뒤 시설을 열지 않는다", async t => {
  const {buildBuildings}=await import("../src/lib/map/meshes.ts");
  const {hostBuildingMask}=await import("../src/lib/map/host-buildings.ts");
  const built=buildBuildings(read("buildings.geojson"),terrain,projector);
  const stock=new THREE.Mesh(built.geometry,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
  const mask=hostBuildingMask(built.geometry,built.pick);
  mask(allRecords);
  const rem=mask.remainder;
  rem.material=stock.material;
  stock.userData.remainder=rem;
  stock.add(rem);
  stock.updateMatrixWorld();
  const groups={buildings:stock,civic:new THREE.Group()};
  for(const kind of ["school","community_center"]) groups.civic.add(markers(civic.filter(r=>r.props.kind===kind),kind));
  for(const [kind,model] of [["pharmacies","pharmacy"],["clinics","clinic"],["libraries","library"]]){
    groups[kind]=new THREE.Group().add(markers(placeRecords[kind],model));
  }
  const camera=new THREE.PerspectiveCamera(38,1280/716,2,40000);
  const raycaster=new THREE.Raycaster();
  let hits;
  // Inspect the same raw intersections as the actual handler. Capture once
  // per tap rather than raycasting all 253k stock triangles twice.
  raycaster.intersectObjects=function(objects,recursive){
    assert.ok(objects.includes(stock) && objects.includes(rem));
    hits=THREE.Raycaster.prototype.intersectObjects.call(this,objects,recursive);
    return hits;
  };
  const rows=[...placeRecords.clinics,...placeRecords.pharmacies];
  const original=rows.map(r=>[r.x,r.z,r.props.drawX,r.props.drawZ]);
  for(const phi of [.98,1.25]){
    let checked=0,blocked=0;
    for(const r of rows){
      const g=groups[r.props.kind].children[0],index=g.userData.records.indexOf(r);
      const matrix=new THREE.Matrix4();
      g.getMatrixAt(index,matrix);
      placeMapCamera(camera,new THREE.Vector3(r.x,r.y,r.z),{radius:400,theta:-.42,phi},terrain,projector);
      const probe=new THREE.Box3().setFromBufferAttribute(g.geometry.attributes.position)
        .applyMatrix4(matrix).getCenter(new THREE.Vector3()).project(camera);
      const pointer=new THREE.Vector2(Math.round(640*probe.x)/640,Math.round(358*probe.y)/358);
      let picked;
      const selected=click(camera,pointer,groups,{
        buildings:stock,buildingPick:built.pick,buildingRecords:built.records,raycaster,showBuilding(b){picked=b;},
      });
      const first=hits[0];
      assert.ok(first,r.props.name);
      const building=first.object===stock || first.object===rem;
      if(building){
        const id=(first.object.userData.buildingPick??built.pick)[first.faceIndex];
        assert.equal(picked,built.records[id],r.props.name);
        assert.equal(selected,undefined);
      } else if(first.object===g && first.instanceId===index){
        assert.equal(selected,r.props.id);
      }
      const marker=hits.find(h=>h.object!==stock && h.object!==rem);
      if(marker?.object!==g || marker.instanceId!==index)continue;
      checked++;
      if(building && first.distance+1<marker.distance)blocked++;
      if(r.props.id==="C2107698" && phi===.98){
        assert.equal(picked?.n,"103","도담약국 뒤가 아닌 앞의 103동 선택");
        assert.ok(marker.distance-first.distance>100);
        const layersRef={current:{buildings:false,pharmacies:true,clinics:true,civic:true,libraries:true}};
        assert.equal(click(camera,pointer,groups,{buildings:stock,layersRef}),r.props.id,"건물 숨김 후 약국 선택");
      }
    }
    assert.ok(blocked>0 && checked>blocked);
    t.diagnostic(`phi=${phi} · ${rows.length}곳 · 시설 중 첫 교차가 목표인 ${checked}곳 중 앞 건물 ${blocked}곳`);
  }
  assert.deepEqual(rows.map(r=>[r.x,r.z,r.props.drawX,r.props.drawZ]),original);
  rem.geometry.dispose();
  stock.geometry.dispose();
  stock.material.dispose();
});

test("오산역 전용 모형과 이름은 같은 건물 설정을 따른다",()=>{
  const pin=scene.pins.find(p=>p.kind==="station"&&p.name==="오산역");
  assert.ok(pin);
  function layerExpression(node){
    if(ts.isVariableDeclaration(node) && node.name.getText(ast)==="layer" && node.initializer?.getText(ast).includes("pin.kind")){
      return node.initializer.getText(ast);
    }
    return ts.forEachChild(node,layerExpression);
  }
  const expr=layerExpression(ast);
  assert.ok(expr);
  const layer=runInNewContext(expr,{site:{model:"station"},pin});
  const camera=new THREE.PerspectiveCamera(38,1,2,40000);
  camera.position.set(pin.point.x,600,pin.point.z);
  camera.lookAt(pin.point);
  camera.updateMatrixWorld();
  const groups={buildings:new THREE.Group(),roads:new THREE.Group()};
  for(const buildings of [false,true]) for(const roads of [false,true]){
    const layersRef={current:{buildings,roads}};
    assert.equal(layersRef.current[layer],buildings);
    assert.equal(click(camera,new THREE.Vector2(),groups,{layersRef}),buildings?"/#site-osan-station":undefined);
  }
});

test("실제 버스·노선 정류장·전용 시설·절단 건물이 겹칠 때 가장 앞에 켜진 대상만 선택", async()=>{
  const {busGeometry,pinGeometry}=await import("../src/lib/map/miniatures.ts");
  const camera=new THREE.PerspectiveCamera(38,1,2,40000);
  camera.position.z=190;
  camera.updateMatrixWorld();
  const make=(geometry,y,z)=>{
    const m=new THREE.InstancedMesh(geometry,new THREE.MeshBasicMaterial(),1);
    m.setMatrixAt(0,new THREE.Matrix4().makeTranslation(0,y,z));
    return m;
  };
  const vehicle=make(busGeometry(0x329b78,false),0,60);
  const stop=make(pinGeometry(0xc47a45,false,"pin").scale(8,8,8),-2,30);
  stop.userData.routeStops=[{name:"시청 앞"}];
  stop.userData.routeNo="5";
  const routeLine=new THREE.Group().add(stop);
  const building=new THREE.Mesh(new THREE.BoxGeometry(25,25,5),new THREE.MeshBasicMaterial());
  building.position.z=-30;
  const cut=new THREE.Mesh(building.geometry,building.material);
  cut.position.z=120;
  cut.userData.buildingPick=new Uint32Array(12).fill(1);
  building.userData.remainder=cut;
  building.add(cut);
  building.updateMatrixWorld();
  const model=make(new THREE.BoxGeometry(20,20,5),0,0);
  model.userData.siteIds=["test-market"];
  const groups={buildings:building,buses:new THREE.Group().add(vehicle)};
  let front;
  const select=()=>{
    front=null;
    const id=click(camera,new THREE.Vector2(),groups,{routeLine,
      scenery:{models:[model]},busRecords:[{props:{id:"bus5"}}],
      buildings:building,buildingPick:new Uint32Array(12),buildingRecords:["stock","cut"],
      showBuilding(value){front=value;},
    });
    return front??id;
  };
  assert.equal(select(),"cut");
  cut.visible=false;
  assert.equal(select(),"bus5");
  vehicle.visible=false;
  assert.equal(select(),"시청 앞");
  routeLine.visible=false;
  assert.equal(select(),"/#site-test-market");
  model.visible=false;
  assert.equal(select(),"stock");
  groups.buildings.visible=false;
  assert.equal(select(),undefined);
});

test("손가락 여백을 눌러도 보이지 않는 뒤 시설을 보정 대상으로 삼지 않는다",()=>{
  const camera=new THREE.PerspectiveCamera(38,1,2,40000);
  camera.position.z=150;
  camera.updateMatrixWorld();
  const record={y:-2,props:{kind:"clinics",id:"hidden",radius:2,drawX:0,drawZ:0,layoutScale:1}};
  const clinic=markers([record],"clinic");
  const stock=new THREE.Mesh(new THREE.BoxGeometry(4,10,2),new THREE.MeshBasicMaterial());
  stock.position.z=45;
  stock.updateMatrixWorld();
  const groups={buildings:stock,clinics:new THREE.Group().add(clinic)};
  const select=()=>click(camera,new THREE.Vector2(.09,0),groups,{
    mobile:true,tap:{clientX:218,clientY:200},scenery:null,buildings:stock,placeRecords:{clinics:[record]},
    renderer:{domElement:{getBoundingClientRect:()=>({top:0,left:0,width:400,height:400})}},
    drawX:r=>r.props.drawX,drawY:r=>r.y,drawZ:r=>r.props.drawZ,
  });
  assert.equal(select(),undefined);
  stock.visible=false;
  assert.equal(select(),"hidden");
});

const { platformNumber, stopRadius, stopView, stopLabelLimit } = await import("../src/lib/map/stop-view.ts");
const { clearStopCentres, facilityClearance } = await import("../src/lib/map/facility-layout.ts");

function platformLayer(variant, current) {
  const extras = new Map(), root = new THREE.Group(), facilityById = new Map();
  const snippet = syncLayer(ast);
  const context = {
    THREE, groups: {}, layersRef: { current: {} }, terrainGrid: terrain, projector, markersRef: {current},
    localLayer: undefined, lastLocalId: undefined, lastSurface: undefined, surface: undefined,
    lastLayoutNear: undefined, lastMarkers: undefined, lastPlaces: undefined, lastVariant: "", lastLayers: undefined,
    lastSiteMinute: -1, drawnPlaces: [], variantRef: {current:variant}, extras, stopIds:new Set(), otherLabels:[],
    scenery:{siteRecords:[],syncSites(){},reserveGroves(){}}, facilityById, root, onCenterChangeRef:{},
    civicRecords:[], placeLayers:[], mobile:true, layoutFacilities, drapeFacilities, markersFromPoints,
    stopRadius, stopView, maskHosts:undefined,
    markerMesh(records,color,radius,mobile,scale,kind) {
      return new THREE.InstancedMesh(facilityGeometry(kind,mobile).scale(radius,radius,radius),
        new THREE.MeshBasicMaterial(),records.length);
    },
  };
  const sync=runInNewContext(ts.transpileModule("("+snippet+")", {
    compilerOptions:{target:ts.ScriptTarget.ES2022},
  }).outputText,context);
  sync(true);
  const mesh=extras.get("stop");
  assert.ok(mesh);
  const data=mesh.userData;
  return {extras,mesh,data,sync,context,update:(camera,distant=false)=>data.updateStops(camera,distant,data.records,data.platforms)};
}

test("정류장 양방향과 동일 좌표의 플랫폼은 전체·집·등록 지도에서 서로 다른 클릭 대상",()=>{
  const camera=new THREE.PerspectiveCamera(38,1,2,40000);
  const coord={lon:127.067,lat:37.15,label:"오산",kind:"stop",image:"bus_stop.png"};
  const pair=["223000001","223000003"].map(id=>({...coord,id:"stop:"+id}));
  const outside={...coord,id:"stop:far",lon:127.02};
  for (const variant of ["home","register","city"]) {
    const {mesh,extras,data,update,sync,context}=platformLayer(variant,[outside,...pair]);
    assert.equal(data.records.length,3);
    for (let i=0;i<pair.length;i++) {
      const row=data.records[i+1];
      const {drawX:x,drawZ:z}=row.props;
      camera.position.set(x,row.y+180,z);
      camera.lookAt(x,row.y,z);
      camera.updateMatrixWorld();
      update(camera);
      assert.equal(mesh.count,2);
      assert.equal(data.markers[i],pair[i]);
      const version=mesh.instanceMatrix.version;
      update(camera);
      assert.equal(mesh.instanceMatrix.version,version);
      const received=[];
      const onMarkerRef={current:m=>received.push(m)};
      const options={extras,onMarkerRef,scenery:null,variantRef:context.variantRef};
      click(camera,new THREE.Vector2(),{},options);
      assert.deepEqual(received,[pair[i]]);
      const roof=new THREE.Mesh(new THREE.BoxGeometry(50,20,50),new THREE.MeshBasicMaterial());
      roof.position.set(x,row.y+60,z); roof.updateMatrixWorld();
      click(camera,new THREE.Vector2(),{buildings:roof},{...options,buildings:roof,
        buildingRecords:["roof"],buildingPick:new Uint32Array(12),showBuilding:id=>received.push(id)});
      assert.equal(received.at(-1),"roof");
    }
    const routePin=new THREE.InstancedMesh(new THREE.BoxGeometry(8,8,8),new THREE.MeshBasicMaterial(),1);
    routePin.setMatrixAt(0,new THREE.Matrix4().makeTranslation(camera.position.x,camera.position.y-50,camera.position.z));
    routePin.userData.routeStops=[{gbis_station_id:"223000003",name:"오산"}];
    let stop;
    click(camera,new THREE.Vector2(),{buses:new THREE.Group()},{extras,scenery:null,
      routeLine:new THREE.Group().add(routePin),onMarkerRef:{current:m=>{stop=m;}}});
    assert.equal(stop,pair[1]);
    update(camera,true);
    assert.ok(mesh.geometry.index.count/3<=120);
    context.markersRef.current=[outside];
    sync(false); update(camera);
    assert.equal(mesh.count,0);
    assert.equal(data.markers.length,0);
    camera.position.x=data.records[0].x;
    camera.updateMatrixWorld(); update(camera);
    assert.equal(mesh.count,1);
    assert.equal(data.markers[0],outside);
    context.markersRef.current=[];
    sync(false);
    assert.equal(mesh.visible,false);
  }
});

test("공개 승차 정류장 전체의 배치와 시야 경계, 축소 시 모델 유지 및 표찰 예산",async()=>{
  const {GET}=await import("../src/app/api/bus-stops/route.ts");
  const {stops,other_stops}=await (await GET()).json();
  const list=[...stops,...other_stops].map(s=>({kind:"stop",id:"stop:"+s.station_id,lon:s.lon,lat:s.lat,label:s.name,image:""}));
  const {mesh,data,update}=platformLayer("city",list);
  const records=data.records;
  assert.equal(records.length,list.length);
  assert.equal(records.length,452);
  assert.equal(new Set(records.map(r=>r.props.id)).size,list.length);
  const combined=[...structuredClone(allRecords),...records];
  layoutFacilities(combined);
  const {buildBuildings}=await import("../src/lib/map/meshes.ts");
  const {hostBuildingMask}=await import("../src/lib/map/host-buildings.ts");
  const {geometry,pick}=buildBuildings(read("buildings.geojson"),terrain,projector);
  const {coversPoint}=hostBuildingMask(geometry,pick);
  const covered=()=>records.filter(r=>coversPoint(r.props.drawX,r.props.drawZ)).length;
  const before=covered();
  clearStopCentres(combined,coversPoint);
  assert.ok(covered()<=before && covered()<=2);
  const bounds=combined.map(r=>{
    const c=facilityClearance(r),s=r.props.layoutScale;
    return {r,x:r.props.drawX,z:r.props.drawZ,w:c.width*s,d:c.depth*s};
  });
  for (const a of bounds.filter(b=>b.r.props.kind==="stop")) {
    assert.ok(a.w>0 && Math.hypot(a.x-a.r.x,a.z-a.r.z)<=10.00001);
    assert.ok(!bounds.some(b=>a!==b && Math.abs(a.x-b.x)<a.w+b.w-1e-6 && Math.abs(a.z-b.z)<a.d+b.d-1e-6));
  }
  drapeFacilities(records,terrain,projector);
  const camera=new THREE.PerspectiveCamera(38,390/844,2,40000);
  for (const [i,r] of records.entries()) {
    const radius=i%2 ? 950 : 590;
    placeMapCamera(camera,new THREE.Vector3(r.x,0,r.z),{radius,theta:i*.3,phi:.75},terrain,projector);
    update(camera);
    assert.ok(mesh.count>0 && mesh.count<records.length/4);
    assert.ok(data.markers.includes(list[i]));
    assert.ok(data.markers.every((m,j)=>m.id===data.visibleStops[j].props.id));
  }
  const ray=new THREE.Raycaster();
  for (const [i,r] of records.entries()) {
    const {drawX:x,drawZ:z}=r.props;
    camera.position.set(x,r.y+400,z);
    camera.lookAt(x,r.y,z);
    camera.updateMatrixWorld();
    update(camera);
    ray.setFromCamera(new THREE.Vector2(),camera);
    const hit=ray.intersectObject(mesh,false)[0];
    assert.equal(data.markers[hit?.instanceId],list[i],list[i].id);
  }
  camera.aspect=2; camera.updateProjectionMatrix();
  placeMapCamera(camera,new THREE.Vector3(0,0,0),{radius:16000,theta:0,phi:.28},terrain,projector);
  update(camera,true);
  assert.ok(mesh.count>records.length*.8);
  assert.equal(stopLabelLimit(16000,1280*800,false),0);
  assert.equal(stopLabelLimit(950,390*844,true),1);
  assert.equal(platformNumber("정류장 24379",950),"24379");
  assert.equal(platformNumber("정류장 24380",1051),undefined);
  assert.equal(platformNumber("정류장 223000267",500),undefined);
  assert.ok(stopLabelLimit(580,390*844,true)<=3);
  assert.ok(stopLabelLimit(580,1920*1080,false)<=6);
});
