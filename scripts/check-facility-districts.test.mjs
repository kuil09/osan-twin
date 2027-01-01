import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { districtOf, districtSections } from "./check-facility-districts.mjs";

const base=new URL("../",import.meta.url);
const read=path=>readFileSync(new URL(path,base),"utf8");
registerHooks({resolve(id,ctx,next){
  if(!ctx.parentURL?.startsWith(base.href+"src/")) return next(id,ctx);
  if(id.endsWith(".json")) return {...next(id,ctx),importAttributes:{type:"json"}};
  if(id.startsWith("@/")) id=new URL("src/"+id.slice(2),base).href;
  return next(id.startsWith(".")||id.startsWith("file:") ? id+".ts" : id,ctx);
}});
const { readReviewedFacilities,resolveFacilityReview,facilityCounts } = await import("../src/lib/map/facility-assignments.ts");
const { readMapDataText }=await import("../src/lib/map/map-data.ts");
const raw=JSON.parse(read("data/facilities.geojson"));
const review=JSON.parse(read("src/lib/map/facility-review.json"));
const boundary=JSON.parse(read("src/lib/map/district-boundaries.json")).features;

test("여러 다각형과 내부 구멍의 행정동을 구분한다",()=>{
  const rect=(a,b)=>[[a,a],[a,b],[b,b],[b,a],[a,a]];
  const area={properties:{name:"외곽"},geometry:{coordinates:[[rect(0,6),rect(1,3)],[rect(8,9)]]}};
  assert.equal(districtOf([area],[4,4]),"외곽");
  assert.equal(districtOf([area],[2,2]),undefined);
  assert.equal(districtOf([area],[8.5,8.5]),"외곽");
  assert.throws(()=>districtOf([area,area],[4,4]),/중첩/);
});

test("출처 검사에서는 원장 순서·지도 경계·주소 대표점·교정 결과의 변화를 감지한다",()=>{
  const doc=districtSections(read).join("\n");
  assert.match(doc,/교정 적용 239행/);
  for(const input of Object.keys(review.inputs)) {
    assert.throws(()=>districtSections(p=>read(p)+(p===input ? " " : "")),/다시 실행/);
  }
  const mutated=structuredClone(review);
  mutated.changes.find(r=>r.source==="address_book").point[0]+=0.01;
  assert.throws(()=>districtSections(p=>p.endsWith("facility-review.json")?JSON.stringify(mutated):read(p)),/대표점/);
  assert.throws(()=>resolveFacilityReview({...raw,features:raw.features.slice(1)}),/행 수/);
  assert.throws(()=>resolveFacilityReview({...raw,features:raw.features.toReversed()}),/순서/);
});

test("시설 지도는 별도 대조 위치를 사용하고 기존 원본과 명부 기준일을 보존한다",async()=>{
  const old=structuredClone(raw);
  const resolved=resolveFacilityReview(raw);
  assert.deepEqual(raw,old);
  assert.deepEqual(resolved,await readReviewedFacilities());
  const map=JSON.parse(await readMapDataText("facilities.geojson"));
  const ids=new Set(map.features.map(f=>JSON.stringify(f)));
  assert.equal(map.features.length,2570);
  for(const entry of review.changes) {
    const item=resolved.features[entry.index];
    const prior=old.features[entry.index];
    const p=item.properties;
    assert.equal(p.reference_date,prior.properties.reference_date);
    assert.equal(p.hd,entry.dong);
    assert.equal(districtOf(boundary,item.geometry.coordinates),entry.boundaryDong??entry.dong);
    if(entry.source) {
      assert.equal(p.prec,"address_point");
      assert.equal(p.representative,"도로명주소 대표점");
      assert.equal(p.point_reference,entry.source==="gg_factory"?review.companies.reference:undefined);
    } else assert.deepEqual(item.geometry,prior.geometry);
  }
  assert.ok(review.changes.filter(e=>ids.has(JSON.stringify(resolved.features[e.index]))).length>210);
  assert.equal(map.features.filter(f=>f.properties.boundary_dong).length,2);
  const far=old.features.findIndex(({geometry:g},i)=>Math.abs(g.coordinates[1]-resolved.features[i].geometry.coordinates[1])>0.025 ||
    Math.abs(g.coordinates[0]-resolved.features[i].geometry.coordinates[0])>0.04);
  assert.ok(far>=0);
  const moved=resolved.features[far];
  assert.equal(moved.properties.cs,"gg_factory");
  assert.equal(moved.properties.hd,"세마동");
  assert.ok(ids.has(JSON.stringify(moved)));
});

test("동별 안내는 현재 시설 원장과 같은 동을 쓰고 보관 자료는 제외한다",async()=>{
  const {features}=await readReviewedFacilities();
  const totals=new Map();
  for(const {properties:{name}} of boundary) {
    const rows=facilityCounts(features,name);
    for(const [k,n] of rows) totals.set(k,(totals.get(k)??0)+n);
    assert.equal(new Map(rows).get("sports_facility"),features.filter(f=>f.properties.t==="sports_facility"&&f.properties.hd===name).length);
  }
  assert.equal(totals.get("sports_facility"),328);
  assert.equal(totals.get("indoor_air_facility"),105);
  assert.equal(totals.get("pharmacy"),103);
  assert.equal(totals.get("bus_stop_molit"),484);
  for(const t of ["bus_stop","cctv_official","ev_charger","public_toilet","heat_shelter","protected_tree","kindergarten"])
    assert.equal(totals.has(t),false);
});
