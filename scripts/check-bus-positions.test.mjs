// Offline fixtures only. No provider keys, file writes or HTTP.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { currentPosition, positionView, selectedVehicle } from "../src/lib/live/bus-positions.ts";

const now = Date.parse("2027-01-01T00:05:00+09:00");
const stamp = age => new Date(now-age).toISOString();
const first = "GGB241318008", second = "GGB241317012";
const bus = (route,age) => ({route_id:route,id:"fixture",collected_at:stamp(age),next_stop:"종합운동장"});
const fresh = bus(first,1000), older = bus(second,599999);
const feed = {mode:"live", collected_at:older.collected_at, buses:[fresh,older],
  routes:[fresh,older].map(b=>({id:b.route_id,position_at:b.collected_at,running:1}))};

test("위치 시각은 자정과 무관하게 10분에 만료되며 누락·미래 시각을 거른다",()=>{
  for (const date of ["", "unknown", stamp(-30001), stamp(600000)]) assert.equal(currentPosition(date,now),false);
  assert.equal(currentPosition(older.collected_at,now),true);
});

test("탭 복귀 시 오래된 노선만 제거하고 마지막 차량이 만료되면 시각·대수도 지운다",()=>{
  const view=positionView(feed,now);
  assert.equal(view.expiresAt,now+1);
  assert.equal(view.time,older.collected_at);
  const resumed=positionView(feed,view.expiresAt);
  assert.deepEqual(resumed.buses,[fresh]);
  assert.deepEqual(resumed.routes.map(r=>r.running),[1,null]);
  assert.equal(resumed.time,fresh.collected_at);
  const empty=positionView(feed,resumed.expiresAt);
  assert.equal(empty.time,"");
  assert.deepEqual(empty.routes.map(r=>r.running),[null,null]);
  assert.deepEqual(empty.buses,[]);
});

test("조회 장애·연결 해제·기준 자료·이전 캐시에서는 시각과 차량을 복원하지 않는다",()=>{
  for(const input of [null,{...feed,mode:"snapshot"},{...feed,hide_positions:true},{...feed,stale:true},
    {...feed,routes:[{id:first,running:1}],collected_at:stamp(86421000)}]) {
    const view=positionView(input,now);
    assert.equal(view.time,"");
    assert.deepEqual(view.buses,[]);
    assert.ok(view.routes.every(r=>r.running===null));
  }
});

test("뒤로 가기는 같은 노선과 차량의 최신 자료만 표시하고 사라진 차량은 비운다",()=>{
  const updated={...fresh,next_stop:"시청앞"};
  assert.equal(selectedVehicle([older,updated],fresh,now),updated);
  assert.equal(selectedVehicle([older],fresh,now),undefined);
  assert.equal(selectedVehicle([],fresh,now),undefined);
  assert.equal(selectedVehicle([fresh],fresh,now+599000),undefined);
});

const src=new URL("../src/",import.meta.url);
registerHooks({resolve(id,ctx,next) {
  if (!ctx.parentURL?.startsWith(src.href)) return next(id,ctx);
  const mock=code=>({url:"data:text/javascript,"+encodeURIComponent(code),shortCircuit:true});
  if (id==="node:fs/promises") return mock("import * as fs from 'node:fs/promises'; export const readFile=(p,enc)=>p.startsWith('/tmp/')?JSON.stringify(globalThis.positionFixture):fs.readFile(p,enc);export const mkdir=()=>{};export const writeFile=()=>{};");
  if (id==="@/lib/live/keys") return mock("export const gbisKey=()=>''");
  if (id.startsWith("@/")) return next(new URL(id.slice(2)+".ts",src).href,ctx);
  return next(id,ctx);
}});

test("서버는 관측한 노선의 0대와 조회하지 않은 노선을 구별하고 오래된 시각은 내보내지 않는다",async t=>{
  t.mock.method(globalThis,"fetch",()=>assert.fail("No live calls"));
  t.mock.method(Date,"now",()=>now);
  globalThis.positionFixture={mode:"live",collected_at:stamp(86421000),buses:[bus(second,86421000)],
    routes:{[first]:{fetchedAt:stamp(1000),stale:false},[second]:{fetchedAt:stamp(86421000),stale:false}}};
  const {getBusFeed}=await import("../src/lib/live/buses.ts?cached");
  const active=await getBusFeed({snapshot:true,routeId:first});
  assert.equal(active.routes.find(r=>r.id===first).running,0);
  assert.ok(active.routes.every(r=>r.id===first || r.running===null));
  for (const routeId of [second,"unknown"]) {
    const view=await getBusFeed({snapshot:true,routeId});
    assert.deepEqual([view.collected_at,view.age_seconds,view.hide_positions,view.buses],["",null,true,[]]);
    assert.ok(view.routes.every(r=>r.running===null && r.position_at===null));
  }
  globalThis.positionFixture={};
  const {getBusFeed:cold}=await import("../src/lib/live/buses.ts?cold");
  const empty=await cold({snapshot:true});
  assert.deepEqual([empty.collected_at,empty.hide_positions,empty.buses],["",true,[]]);
  delete globalThis.positionFixture;
});
