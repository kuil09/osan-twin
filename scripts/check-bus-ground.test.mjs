// node --experimental-strip-types --test scripts/check-bus-ground.test.mjs
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";

const src=new URL("../src/",import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(!ctx.parentURL?.startsWith(src.href) || !(id.startsWith("@/") || id.startsWith("."))) return next(id,ctx);
    const url=id.startsWith("@/")?new URL(id.slice(2),src):new URL(id,ctx.parentURL);
    if (url.pathname.endsWith(".json")) return {url:url.href,shortCircuit:true,importAttributes:{type:"json"}};
    return next(url.href+".ts",ctx);
  },
});
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
const { roadSurface, groundBuses } = await import("../src/lib/map/bus-ground.ts");
const { busGeometry } = await import("../src/lib/map/miniatures.ts");
const { buildRoads, createProjector, markersFromPoints } = await import("../src/lib/map/meshes.ts");

test("동일 좌표의 겹친 교량 상단을 선택하고 바로 옆 도로로 끌어당기지 않는다",()=>{
  const geometry=new THREE.BufferGeometry();
  geometry.setAttribute("position",new THREE.Float32BufferAttribute([
    0,2,0, 10,2,0, 0,2,10,
    0,7,0, 10,12,0, 0,7,10
  ],3));
  const height=roadSurface(geometry);
  assert.equal(height(6,3,1),10);
  assert.equal(height(6,4,1),10);
  assert.equal(height(6,4.01,1),1);
  assert.equal(height(6,3,15),15);
  geometry.dispose();
});

test("오산 버스 좌표에서 수직 광선과 일치하고 차종·배율·도로 레이어를 바꿔도 바퀴가 바닥에 닿는다",t=>{
  const read=file=>JSON.parse(readFileSync(new URL("../data/"+file,import.meta.url)));
  const terrain=read("terrain.json"), project=createProjector(terrain);
  const {roads,rails,traffic}=buildRoads(read("roads.geojson"),terrain,project);
  const mesh=new THREE.Mesh(roads,new THREE.MeshBasicMaterial({side:THREE.DoubleSide}));
  t.after(()=>{roads.dispose();rails.dispose();mesh.material.dispose();traffic.dispose()});
  const rows=read("live_bus_sample.json").buses.filter(r=>r.in_osan);
  const records=markersFromPoints(rows.map(({lat,lon})=>({lat,lon,props:{}})),terrain,project,0);
  assert.equal(records.length,rows.length);
  assert.ok(records.length>0);
  const original=records.map(({x,y,z})=>[x,y,z]);
  const height=roadSurface(roads);
  let hits=0;
  const expected=records.map(({x,y,z})=>{
    const ray=new THREE.Raycaster(new THREE.Vector3(x,1000,z),new THREE.Vector3(0,-1,0));
    const hit=ray.intersectObject(mesh,false)[0];
    if(hit) hits++;
    const top=Math.max(y,hit?.point.y??y);
    assert.ok(Math.abs(top-height(x,z,y))<1e-6);
    return top;
  });
  t.diagnostic(`좌표 ${rows.length}건, 도로 ${hits}, 지면 ${rows.length-hits}`);
  for(const mobile of [true,false]) for(const village of [true,false]){
    const model=busGeometry(0xffffff,mobile,village);
    model.computeBoundingBox();
    for(const scale of mobile?[.78,1,1.45]:[1]) for(const enabled of [true,false,true]){
      groundBuses(records,scale,mobile,enabled?height:undefined);
      const gaps=records.map(({y,props},i)=>props.drawY+model.boundingBox.min.y*scale-(enabled?expected[i]:y));
      assert.ok(gaps.every(g=>Math.abs(g-.4)<1e-5));
      assert.deepEqual(records.map(({x,y,z})=>[x,y,z]),original);
    }
    model.dispose();
  }
});
