// node --experimental-strip-types scripts/bench-map-build.mjs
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
const {hostBuildingMask}=await import("../src/lib/map/host-buildings.ts");
const {miniatureScene}=await import("../src/lib/map/landmarks.ts");
const {readMapDataText}=await import("../src/lib/map/map-data.ts");
const files=["terrain.json","landuse.geojson","water.geojson","roads.geojson","buildings.geojson","dong_stats.json"];
const raw=await Promise.all(files.map(file=>readMapDataText(file)));
for(let run=1;run<=4;run++){
  const timings={};
  const measure=(name,fn)=>{
    const start=performance.now();
    const result=fn();
    timings[name]=Math.round((performance.now()-start)*10)/10;
    return result;
  };
  const [terrain,landuse,water,roads,buildings,dongs]=measure("json",()=>raw.map(v=>JSON.parse(v)));
  const p=mesh.createProjector(terrain);
  measure("terrain",()=>mesh.buildTerrain(terrain,p));
  measure("landuse",()=>mesh.buildLanduse(landuse,terrain,p));
  measure("water",()=>mesh.buildWater(water,terrain,p));
  const road=measure("roads",()=>mesh.buildRoads(roads,terrain,p));
  measure("landmarks",()=>miniatureScene(landuse,roads,terrain,p,true));
  const built=measure("buildings",()=>mesh.buildBuildings(buildings,terrain,p));
  measure("mask",()=>hostBuildingMask(built.geometry,built.pick));
  measure("dong",()=>mesh.buildDongs(dongs,terrain,p));
  console.log(JSON.stringify({run,timings,roadVertices:road.roads.attributes.position.count,buildingVertices:built.geometry.attributes.position.count}));
}
