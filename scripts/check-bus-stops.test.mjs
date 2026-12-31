// node --experimental-strip-types --test scripts/check-bus-stops.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync, readdirSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { test } from "node:test";

const src = new URL("../src/",import.meta.url);
const stub=code=>({url:"data:text/javascript,"+encodeURIComponent(code),shortCircuit:true});
registerHooks({
  resolve(id,ctx,next) {
    if(!ctx.parentURL?.startsWith(src.href))return next(id,ctx);
    if(id==="@/lib/live/local-refresh")return stub("export function refreshedNotices(){return []}");
    if(id==="node:fs/promises")return stub(`
      import * as fs from "node:fs/promises";
      export function readFile(path,...args) {
        if(String(path).includes("/bus_shapes/"))globalThis.shapeReads++;
        if(String(path).endsWith("/osan_relay_stops.json"))globalThis.stopReads++;
        return fs.readFile(path,...args);
      }
    `);
    if(!id.startsWith("@/") && !id.startsWith("."))return next(id,ctx);
    const url=id.startsWith("@/") ? new URL(id.slice(2),src) : new URL(id,ctx.parentURL);
    if(id.endsWith(".json"))return {url:url.href,shortCircuit:true,importAttributes:{type:"json"}};
    return next(url.href+".ts",ctx);
  }
});
globalThis.shapeReads=0;
globalThis.stopReads=0;
const api=await import("../src/app/api/bus-stops/route.ts");
const {nearbyAround}=await import("../src/lib/nearby.ts");
const {haversineM}=await import("../src/lib/format.ts");

test("전체·집 주변 정류장을 동시에 열어도 정적 목록만 한 번 읽는다",async t=>{
  const calls=t.mock.method(globalThis,"fetch",()=>assert.fail("no live calls"));
  const [a,b]=await Promise.all([api.GET(),api.GET()]);
  assert.equal(api.dynamic,"force-static");
  assert.match(a.headers.get("cache-control"),/public, max-age=3600/);
  const text=await a.text();
  assert.equal(text,await b.text());
  const {collected_at,stops}=JSON.parse(text);
  assert.equal(collected_at,"2026-12-31T06:11:00+09:00");
  assert.equal(stops.length,430);
  for(const field of ["station_id","station_no"])assert.equal(new Set(stops.map(s=>s[field])).size,430);
  for(const stop of stops){
    assert.match(stop.station_no,/^\d{5}$/);
    assert.match(stop.station_id,/^\d{9}$/);
    assert.doesNotMatch(stop.name,/미정차/);
    assert.ok(!("dist_m" in stop) && stop.routes.length);
    assert.ok(stop.direction || stop.directionExamples?.length);
    assert.equal(new Set(stop.routes.map(r=>r.id)).size,stop.routes.length);
  }
  const pair=stops.filter(s=>s.name==="대우푸르지오");
  assert.deepEqual(pair.map(s=>[s.station_id,s.station_no,s.directionExamples[0].next_stop]),[
    ["223000267","24379","원동푸르지오후문"],["223000268","24380","오산마을.한국마트"],
  ]);
  assert.equal(stops.find(s=>s.station_id==="223000317").direction,"한신대입구");
  const {lat,lon}=pair[0];
  const chosen=await nearbyAround(lat,lon,900);
  const expected=stops.map(s=>({s,d:haversineM(lat,lon,s.lat,s.lon)})).filter(x=>x.d<=900).sort((a,b)=>a.d-b.d);
  assert.ok(expected.length>6);
  assert.deepEqual(chosen.stops,expected.map(({s,d})=>({...s,dist_m:Math.round(d)})));
  assert.equal(chosen.stop.station_id,pair[0].station_id);
  assert.ok(chosen.routes.length<=3);
  const outside=await nearbyAround(lat+0.00001,lon,0);
  assert.deepEqual(outside.stops.map(s=>s.station_id),[pair[0].station_id]);
  assert.equal(globalThis.stopReads,1);
  assert.equal(globalThis.shapeReads,0);
  assert.equal(calls.mock.callCount(),0);
  t.diagnostic("city bytes "+Buffer.byteLength(text)+", gzip "+gzipSync(text).length+", local platforms "+chosen.stops.length);
});

test("승차 방향 전수와 모바일 단축번호를 원자료에서 다시 생성해 대조한다",async()=>{
  const {buildStopIndex}=await import("./build-bus-stop-index.mjs");
  const snapshot=JSON.parse(readFileSync(new URL("lib/live/boarding-index.json",src),"utf8"));
  assert.deepEqual(await buildStopIndex(),snapshot);
  const {stops}=await (await api.GET()).json();
  const routes=new Set(stops.flatMap(s=>s.routes.map(r=>r.id)));
  assert.equal(globalThis.shapeReads,routes.size);
});

test("공개 목록 전용 22곳과 승차 430곳을 분리하고 모든 위치·번호·노선 종점을 대조한다",async()=>{
  const {stops,other_stops}=await (await api.GET()).json();
  const {homeDistrict}=await import("../src/lib/home-candidate.ts");
  const {isRelayOsanStop}=await import("../src/lib/osan-stops.ts");
  const all=[...stops,...other_stops];
  assert.equal(all.length,452);
  assert.equal(new Set(all.map(s=>s.station_id)).size,452);
  assert.equal(new Set(all.map(s=>s.station_no)).size,452);
  assert.equal(new Set(all.map(s=>s.name)).size,282);
  assert.equal(new Set(all.map(s=>[s.lat,s.lon].join(","))).size,452);
  for(const stop of all) {
    assert.ok(homeDistrict(stop.lon,stop.lat),stop.name);
    assert.doesNotMatch(stop.name,/미정차/);
    assert.match(stop.station_no,/^\d{5}$/);
  }
  const dir=new URL("../data/bus_shapes/",import.meta.url);
  const paths=readdirSync(dir).filter(f=>f.endsWith(".json")).map(file=>JSON.parse(readFileSync(new URL(file,dir),"utf8")));
  assert.equal(paths.length,137);
  let terminals=0,external=0,unmatched=0;
  for(const stop of other_stops) {
    assert.deepEqual(stop.routes,[]);
    assert.equal(await isRelayOsanStop(stop.station_id),false);
    const visits=paths.flatMap(({stops:path,route_no})=>path.flatMap((row,i)=>row.gbis_station_id===stop.station_id?[{last:i===path.length-1,local:row.in_osan,route_no}]:[]));
    const numbers=new Set(visits.map(v=>v.route_no));
    if(stop.boarding==="terminal"){
      assert.deepEqual(new Set(stop.terminal_routes),numbers);
      assert.equal(stop.passing_routes,undefined);
      assert.ok(visits.length && visits.every(v=>v.last));
      terminals++;
    }else{
      assert.equal(stop.boarding,"listed");
      assert.ok(visits.every(v=>!v.local));
      assert.equal(stop.terminal_routes,undefined);
      if(visits.length){
        assert.equal(stop.city,stop.station_id.startsWith("214")?"경기도 평택시":"경기도 화성시");
        assert.deepEqual(new Set(stop.passing_routes),numbers);
        external++;
      }else{
        assert.equal(stop.passing_routes,undefined);
        unmatched++;
      }
    }
  }
  assert.deepEqual([terminals,external,unmatched],[7,3,12]);
  const local=await nearbyAround(37.15,127.07,15000);
  assert.equal(local.stops.length,430);
  assert.ok(local.stops.every(s=>!other_stops.some(other=>other.station_id===s.station_id)));
});
