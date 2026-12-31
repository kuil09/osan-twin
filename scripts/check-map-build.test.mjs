// node --experimental-strip-types --test scripts/check-map-build.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { buildInSlices, buildImmediately } from "../src/lib/map/build-tasks.ts";
import { registerHooks } from "node:module";


const src=new URL("../src/",import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(!ctx.parentURL?.startsWith(src.href) || !(id.startsWith("@/") || id.startsWith("."))) return next(id,ctx);
    const url=id.startsWith("@/")?new URL(id.slice(2),src):new URL(id,ctx.parentURL);
    if (url.pathname.endsWith(".json")) return {url:url.href,shortCircuit:true,importAttributes:{type:"json"}};
    return next(url.href+".ts",ctx);
  },
});
const mesh=await import("../src/lib/map/meshes.ts");

const {readMapDataText}=await import("../src/lib/map/map-data.ts");

test("cancelled map stops before starting or resuming additional work",async()=>{
  let processed=0;
  function* steps(){
    processed++;
    yield;
    processed++;
    return {done:true};
  }
  assert.equal(await buildInSlices(steps(),()=>true),null);
  assert.equal(processed,0);
  assert.equal(await buildInSlices(steps(),()=>processed===1),null);
  assert.equal(processed,1);
  assert.deepEqual(buildImmediately(steps()),{done:true});
  assert.equal(processed,3);
});

test("sliced construction preserves geometry, traffic, building records and face picking order",async()=>{
  const [terrain,buildings,roads]=await Promise.all(
    ["terrain.json","buildings.geojson","roads.geojson"].map(async name=>JSON.parse(await readMapDataText(name)))
  );
  const p=mesh.createProjector(terrain);
  const built=mesh.buildBuildings(buildings,terrain,p);
  const sliced=await buildInSlices(mesh.buildingSteps(buildings,terrain,p),()=>false);
  const network=mesh.buildRoads(roads,terrain,p);
  const asyncNetwork=await buildInSlices(mesh.roadSteps(roads,terrain,p),()=>false);
  for(const [a,b] of [
    [built.geometry,sliced.geometry], [network.roads,asyncNetwork.roads],
    [network.rails,asyncNetwork.rails], [network.traffic.mesh.geometry,asyncNetwork.traffic.mesh.geometry]
  ]){
    assert.deepEqual(Object.keys(a.attributes),Object.keys(b.attributes));
    for(const name in a.attributes) assert.deepEqual(a.attributes[name].array,b.attributes[name].array);
    assert.deepEqual(a.index?.array,b.index?.array);
  }
  assert.deepEqual(built.pick,sliced.pick);
  assert.deepEqual(built.records,sliced.records);
});

// Every symbol maps to its own source row. These are samples, not a complete surface.
test("침수 추정점은 등급별 모양과 피킹 ID를 유지하고 이웃 표본을 침범하지 않는다", async () => {
  const terrain=JSON.parse(await readMapDataText("terrain.json"));
  const data=JSON.parse(await readMapDataText("scenario_flood.json"));
  assert.equal(data.is_official_flood_map,false);
  const rows=data.cells_lat_lon_lvl_elev_hand;
  const p=mesh.createProjector(terrain);
  const g=mesh.buildFlood(rows,terrain,p);
  const ids=g.userData.samples;
  const position=g.attributes.position;
  assert.equal(ids.length*3,position.count);
  const bounds=rows.map(()=>({n:0,x0:Infinity,x1:-Infinity,z0:Infinity,z1:-Infinity}));
  ids.forEach((id,face)=>{
    const b=bounds[id];
    b.n++;
    for(let i=face*3;i<face*3+3;i++){
      const x=position.getX(i),z=position.getZ(i);
      b.x0=Math.min(x,b.x0); b.x1=Math.max(x,b.x1);
      b.z0=Math.min(z,b.z0); b.z1=Math.max(z,b.z1);
    }
  });
  bounds.forEach((a,i)=>{
    const [lat,lon,level]=rows[i], c=p.xz(lon,lat);
    assert.equal(a.n,level===2?1:8);
    assert.ok(c.x>a.x0 && c.x<a.x1 && c.z>a.z0 && c.z<a.z1);
    for(let j=0;j<i;j++){
      const b=bounds[j];
      if(a.x1>b.x0 && b.x1>a.x0 && a.z1>b.z0 && b.z1>a.z0) assert.fail("침수 표본 겹침 "+i+"/"+j);
    }
  });
  g.dispose();
});
