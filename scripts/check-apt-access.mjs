// node --experimental-strip-types scripts/check-apt-access.mjs [--write]
// Only rebuild straight-line distances. Source reconciliation is documented
// in docs/apartment-access.md. No geocoding, remote APIs or registration.
import assert from "node:assert/strict";
import { readFileSync,writeFileSync } from "node:fs";
import { registerHooks } from "node:module";
const src = new URL("../src/",import.meta.url);
registerHooks({
  resolve(id,context,next) {
    if(!context.parentURL?.startsWith(src.href)||!(id.startsWith("@/")||id.startsWith(".")))return next(id,context);
    const u=id.startsWith("@/")?new URL(id.slice(2),src):new URL(id,context.parentURL);
    return id.endsWith(".json")?{url:u.href,shortCircuit:true,importAttributes:{type:"json"}}:next(u.href+".ts",context);
  }
});
const {haversineM}=await import("../src/lib/format.ts");
const {homeDistrict,homeCandidate}=await import("../src/lib/home-candidate.ts");
const {neighborhoodPoints}=await import("../src/lib/map/neighborhood-points.ts");
const dataset=file=>new URL("../data/"+file,import.meta.url);
const read=file=>JSON.parse(readFileSync(dataset(file),"utf8"));
const profile=read("apt_profiles.json");
const {complexes}=profile;
const {features}=read("facilities.geojson");
const points=neighborhoodPoints(features,read("events.json"));
const choose=type=>points.filter(row=>row.properties.t===type).map(({geometry:{coordinates:[lon,lat]},properties:p})=>({name:p.n,lat,lon}));
const clinics=read("clinics.json");
const sources={
  nearest_school:choose("school_official"), nearest_park:choose("urban_park"),
  nearest_bus_stop:choose("bus_stop_molit"), nearest_library:choose("library"),
  nearest_hospital:clinics.items
};
const counts=Object.fromEntries(Object.entries(sources).map(([k,v])=>[k,v.length]));
assert.deepEqual(counts,{nearest_school:47,nearest_park:110,nearest_bus_stop:484,nearest_library:10,nearest_hospital:264});
assert.equal(sources.nearest_library.find(l=>l.name.includes("청학")).lon,127.0654768);
assert.equal(complexes.length,110);
const markers=features.filter(f=>f.properties.t==="apartment_complex");
assert.equal(markers.length,complexes.length);
const updated={};
for(const c of complexes){
  const label=markers.find(row=>row.properties.n===c.name);
  assert.equal(label.properties.addr,c.address,c.name);
  assert.equal(label.properties.hd,c.haengjeong_dong,c.name);
  assert.deepEqual(label.geometry.coordinates,[c.lon,c.lat],c.name);
  assert.equal(homeDistrict(c.lon,c.lat),c.haengjeong_dong,c.name);
  assert.equal(homeCandidate(c,complexes).name,c.name);
  assert.ok(c.beopjeong_dong,c.name);
  assert.ok(Number.isFinite(c.lat) && Number.isFinite(c.lon),c.name);
  const access={};
  for(const [category,items] of Object.entries(sources)) {
    let metres=Infinity;
    for(const entry of items) {
      const d=haversineM(c.lat,c.lon,entry.lat,entry.lon);
      assert.ok(Number.isFinite(d) && entry.name);
      if(d>=metres) continue;
      metres=d;
      access[category]={name:entry.name,dist_m:Math.round(d)};
    }
    const previous=c.accessibility_straight_line_m?.[category];
    if(previous?.name!==access[category].name)updated[category]=(updated[category]??0)+1;
  }
  if(!process.argv.includes("--write"))assert.deepEqual(c.accessibility_straight_line_m,access,c.name);
  c.accessibility_straight_line_m=access;
}
if(process.argv.includes("--write")) {
  profile.access_basis={checked_at:"2026-12-31",clinic_collected_at:clinics.collected_at,counts};
  writeFileSync(dataset("apt_profiles.json"),JSON.stringify(profile,null,2)+"\n");
}
console.log("단지 110개, 행정동·대표점 및 최단 직선거리 550건 대조",counts,"가장 가까운 시설 이름 변경",updated);
