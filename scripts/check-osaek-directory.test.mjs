import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { compileFunction } from "node:vm";
import ts from "typescript";

const source = new URL("../src/app/market/osaek/guide.ts",import.meta.url);
const {outputText} = ts.transpileModule(readFileSync(source,"utf8"),{
  compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},
});
const guide = {};
compileFunction(outputText,["exports","require"])(guide,createRequire(source));
const { buildings, lanes, areas, readView, shopGroups, shopCount, facilities, project } = guide;
const at = road => buildings.find(b=>b.address===road).shops;

test("오색시장 · 5개 골목과 시장 둘레의 주소, 좌표, 상호 중복을 검사한다",()=>{
  assert.deepEqual(areas.map(a=>shopCount(buildings.filter(b=>b.lane===a.id))),[88,78,31,42,23,20]);
  assert.equal(shopCount(buildings),282);
  assert.equal(new Set(buildings.map(b=>b.address)).size,127);
  assert.equal(new Set(buildings.map(b=>b.lat+","+b.lon)).size,127);
  assert.equal(buildings.filter(b=>b.geocoded).length,18);
  for(const b of buildings){
    assert.ok(b.x>48 && b.x<368 && b.y>40 && b.y<444,b.address);
    assert.ok(!b.address.includes("대원로"));
    assert.equal(new Set(b.shops.map(s=>s.name)).size,b.shops.length);
    for(const s of b.shops) {
      assert.ok(shopGroups.includes(s.group));
      assert.ok(s.name && s.item && !s.item.includes("도소매업"));
    }
  }
});

test("공단의 구체 취급품목은 유지하고, 같은 주소에 상충하는 호수는 한 번만 안내한다",()=>{
  const stalls = at("성호새싹길 31");
  assert.deepEqual(stalls.filter(s=>s.unit?.endsWith("101호")).map(s=>s.name),["돈까스짱 오산오색시장점"]);
  assert.ok(stalls.find(s=>s.name==="땅스부대찌개 오산오색시장점"));
  assert.equal(at("오산로278번길 10").filter(s=>s.name==="천안상회").length,1);
  assert.equal(at("오산로278번길 10").find(s=>s.name==="천안상회").unit,undefined);
  assert.equal(at("성호새싹길 21").find(s=>s.name==="원당찰옥수수").item,"옥수수");
  assert.equal(at("오산로272번길 8").find(s=>s.name==="서산방앗간").item,"방앗간");
  assert.equal(at("오산로278번길 17").find(s=>s.name==="조약국").item,"약국");
});

test("시장 안 지도 · 주소별, 점포별 링크가 전부 같은 위치와 점포로 돌아온다",()=>{
  for(const b of buildings){
    for(const s of b.shops) {
      const view=readView("#"+encodeURIComponent(b.id)+"/"+encodeURIComponent(s.name));
      assert.equal(view.building,b);
      assert.equal(view.shop,s.name);
      assert.equal(view.area.id,b.lane);
    }
  }
  assert.equal(readView("#%E0").area,undefined);
  assert.equal(readView("#invalid").tab,"lanes");
});

test("서쪽 빨강길·동쪽 녹색길, 북쪽 제2주차장, 양방향 정류장과 개방 화장실",()=>{
  const lane = id => lanes.find(a=>a.id===id);
  const facility = id => facilities.find(a=>a.id===id);
  assert.ok(lane("red").x < lane("green").x);
  assert.ok(lane("moms").y < lane("areum").y && lane("areum").y < lane("miso").y);
  assert.ok(project(facility("p2")).y < lane("moms").y);
  assert.ok(project(facility("p1")).y > lane("areum").y && project(facility("p1")).y < lane("miso").y);
  assert.ok(project(facility("center")).x > lane("green").x);
  assert.deepEqual(facilities.filter(f=>f.toilet).map(f=>f.id),["center","p2"]);
  assert.match(facility("center").toilet,/08:00~18:00/);
  assert.match(facility("bus-south").address,/24119.*중원사거리/);
  assert.match(facility("bus-north").address,/24179.*재래시장앞/);
  for (const f of facilities) assert.equal(readView("#"+f.id).facility,f);
});

test("골목 표지는 입체 모형의 해당 길 위에 있고 터치 경로도 같은 선분을 쓴다",()=>{
  const layout=createRequire(source)("../../../lib/map/osaek-layout.json");
  assert.deepEqual(layout.ground,[400,480]);
  assert.deepEqual(Object.keys(layout.paths).sort(),lanes.map(l=>l.id).sort());
  for (const lane of lanes) {
    const {color,segments}=layout.paths[lane.id];
    assert.equal(lane.color,color);
    assert.equal(lane.path,segments.map(([x,y,a,b])=>`M${x} ${y}L${a} ${b}`).join(""));
    assert.ok(segments.every(([x,y,a,b])=>(x===a)!==(y===b)),lane.name);
    assert.ok(segments.some(([x,y,a,b])=>
      Math.min(x,a)<=lane.x && lane.x<=Math.max(x,a) &&
      Math.min(y,b)<=lane.y && lane.y<=Math.max(y,b)
    ),lane.name);
  }
});
