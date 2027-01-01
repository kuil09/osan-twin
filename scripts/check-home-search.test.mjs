// node --experimental-strip-types --test scripts/check-home-search.test.mjs
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {registerHooks} from "node:module";
import test from "node:test";
import {homeIndex,findHomes,pickedHome} from "../src/lib/home-search.ts";

const src=new URL("../src/",import.meta.url);
registerHooks({
  resolve(id,context,next) {
    if (!context.parentURL?.startsWith(src.href) || !id.startsWith(".")) return next(id,context);
    if (id.endsWith(".json")) return {...next(id,context),importAttributes:{type:"json"}};
    return next(id+".ts",context);
  }
});
const {homeDistrict,homeCandidate}=await import("../src/lib/home-candidate.ts");
const read=name=>JSON.parse(readFileSync(new URL(name,src)));
const {rows,shopsAsOf,liftsAsOf}=read("lib/home-addresses.json");
const names=read("lib/apt-review.json").rows;
const apartments=read("../data/apt_profiles.json").complexes.map(item=>({
  ...item,dong:item.haengjeong_dong,legal:item.beopjeong_dong,
  alias:names.find(row=>row.name===item.name && ["confirmed","searchName"].includes(row.status))?.query,
}));
const index=homeIndex(apartments,rows);
const find=query=>findHomes(index,query);
const first=query=>find(query)[0];

test("only building addresses within the matching Osan district, no business, suite or personal fields",()=>{
  assert.equal(shopsAsOf,"2026-09-30");
  assert.equal(liftsAsOf,"2025-12-12");
  assert.ok(rows.length>=4700);
  assert.equal(rows.length,new Set(rows.map(p=>p.road)).size);
  for (const row of rows) {
    assert.deepEqual(Object.keys(row).sort(),["dong","lat","lon","lot","road"]);
    assert.match(row.road,/^[가-힣0-9.ㆍ]+[로길] \d+(?:-\d+)?$/);
    assert.match(row.lot,/^(?:[가-힣]+동(?: 산?\d+(?:-\d+)?)?)?$/);
    assert.ok(row.dong);
    assert.equal(homeDistrict(row.lon,row.lat),row.dong,row.road);
  }
});

test("every apartment is searchable on a cold or failed directory load and appears once at its own point",()=>{
  assert.equal(apartments.length,110);
  for (const idx of [index,homeIndex(apartments)]) {
    for (const apt of apartments) {
      const match=findHomes(idx,apt.name).find(result=>result.name===apt.name);
      assert.ok(match,apt.name);
      assert.equal(homeCandidate(match,apartments).name,apt.name);
      assert.equal(match.lat,apt.lat);
      assert.equal(match.lon,apt.lon);
      const street=apt.address.split(/[,(]/)[0].trim();
      assert.equal(findHomes(idx,street)[0]?.name,apt.name,street);
      assert.equal(findHomes(idx,apt.address)[0]?.name,apt.name,apt.address);
    }
  }
  for (const street of ["청학로173번길 9","청학로173번길 12"]) {
    assert.equal(first(street).name,"대우(1,2차)");
    assert.equal(index.filter(p=>p.name===street).length,0);
  }
  assert.equal(index.filter(i=>i.complex).length,apartments.length);
  assert.equal(index.length,new Set(index.map(r=>r.name+"/"+r.address)).size);
});

test("spacing, Korean aliases, districts and apartment name variants work",()=>{
  for (const query of ["대우 푸르지오 아파트","원동 대우푸르지오","대원2동 대우 푸르지오","대우푸르지오apt",
    "경기 오산시 남부대로 411-15","경기도오산시남부대로411-15","오산시남부대로411-15","원동 826-1"]) {
    assert.equal(first(query)?.name,"대우푸르지오",query);
  }
  assert.equal(first("고현 아이파크").name,"고현 I'PARK");
  assert.ok(find("이편한세상").some(p=>p.name==="e편한세상 오산세교"));
  assert.ok(find("세교2 에스케이뷰 1차").some(p=>p.name==="오산 세교2 SK뷰 1차"));
  assert.equal(first("오산시티자이1단지").name,"오산시티자이1단지");
  assert.ok(find("죽미마을휴먼시아8단지").length);
  assert.deepEqual(find(""),[]);
  assert.deepEqual(find("  ·  "),[]);
  assert.deepEqual(find("경기도 오산시"),[]);
  assert.deepEqual(find("없는도로 107"),[]);
});

test("road, lot and primary numbers resolve consistently without collapsing subnumbers",()=>{
  const place=first("경기도 오산시 경기대로 107");
  assert.equal(place.name,"경기대로 107");
  assert.equal(place,first("원동806-3"));
  for (const query of ["경기도 오산시 경기대로 107 (원동)","경기대로 107(원동)","원동 경기대로 107","대원1동 경기대로 107"])
    assert.equal(first(query),place,query);
  assert.ok(!find("경기대로 107 (은계동)").includes(place));
  assert.equal(place,first("경기대로107"));
  assert.equal(first("가수1로 13").name,"가수주공");
  assert.notEqual(first("가수1로 13-1").name,"가수주공");
  assert.ok(!find("경기대로 10-7").includes(place));
  assert.ok(!find("경기대로 1070").includes(place));
  const pin=pickedHome(place);
  assert.deepEqual(pin,{lat:place.lat,lon:place.lon,source:"search",label:{name:place.name,address:place.lot}});
  assert.equal(homeDistrict(pin.lon,pin.lat),place.dong);
});
