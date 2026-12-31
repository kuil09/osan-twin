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
