// node --experimental-strip-types --test scripts/check-camera-points.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import points from "../src/lib/map/traffic-cameras.json" with {type:"json"};

registerHooks({resolve(id, ctx, next) {
  return next(id === "../format" ? "../format.ts" : id, ctx);
}});
const {matchCamera, nearbyCamera} = await import("../src/lib/map/camera-points.ts");
const point = slug => points.items.find(p => p.slug === slug);
const osan = point("osan");
const stream = (local, name=local.name, id=local.slug) => Object.freeze({
  id, name, provider:"테스트", lat:local.lat, lon:local.lon,
});
const all = Object.freeze(points.items.map(p=>stream(p)));

test("등록 8지점은 이름과 좌표로 각각 연결하며 다른 지점은 별도 거리로 표시한다",()=>{
  assert.equal(all.length,8);
  for (const [i,p] of points.items.entries()) {
    assert.equal(matchCamera(p, all), all[i]);
    const other = nearbyCamera(p, all);
    assert.notEqual(other.camera,all[i]);
    assert.ok(other.meters>=546 && other.meters<=1730);
  }
  assert.deepEqual(nearbyCamera(osan,all),{camera:all[0],meters:546});
  assert.equal(matchCamera(osan,all.filter(s=>s.id!=="osan")),undefined);
});

test("경부선과 제2순환선의 확인된 접두사만 허용하고 방향·숫자·IC를 유지한다",()=>{
  for (const [slug,name] of [
    ["osan","[경부선]오산"],["osan-rest-area","[경부고속도로] 오산 휴게소"],
    ["north-osan-ic","[제2순환선] 북 오산 ic"],["seo-osan-jc","[수도권제2순환고속도로] 서오산 Jc"],
    ["segyo-tunnel-2","[봉담동탄선]세교터널 (서오산) 2"],
  ]) {
    const p=point(slug);
    const a={...stream(p,name),lat:p.lat+.0008};
    assert.equal(matchCamera(p,[a]),a);
  }
  for (const [slug,names] of [
    ["osan",["오산IC","북오산IC","[국도1]오산","[제2순환선]오산","[경부선]오산(서울)","오산휴게소"]],
    ["osan-ic",["오산","북오산IC","[경부선]오산IC"]],
    ["segyo-tunnel-2",["세교터널(동탄)2","세교터널(서오산)1","세교터널","[경부선]세교터널(서오산)2"]],
  ]) {
    const p=point(slug);
    for(const name of names)assert.equal(matchCamera(p,[stream(p,name)]),undefined,name);
  }
});

test("모호한 후보·위치 오류·거리 초과는 재생하지 않고 동일 이름을 우회 추천하지 않는다",()=>{
  const a=stream(osan),b=stream(osan,"[경부선] 오 산","b");
  for(const rows of [[],[a,b],[{...a,lat:NaN}],[{...a,lat:a.lat+.001}],[{...a,lon:a.lon+.004}]]){
    assert.equal(matchCamera(osan,rows),undefined);
    assert.equal(nearbyCamera(osan,rows),undefined);
  }
  const tunnel=point("segyo-tunnel-2");
  assert.equal(nearbyCamera(tunnel,[{...stream(tunnel,"세교터널(동탄)2"),lat:tunnel.lat+.003}]),undefined);
});

test("주변 후보는 좌표 중복·동명 충돌을 빼고 2km 이내 거리 및 ID 순, 원본 순서 유지",()=>{
  const a=stream(point("osan-ic"),"교차로A","b");
  const b={...a,id:"a",name:"교차로B"};
  const c={...a,id:"c",name:"교차로C",lat:osan.lat+.02};
  const d={...a,id:"d",name:"교차로D",lat:osan.lat,lon:osan.lon};
  assert.equal(nearbyCamera(osan,[c,d]),undefined);
  const rows=Object.freeze([c,a,b,d]);
  for(const input of [rows,[...rows].reverse()]) assert.equal(nearbyCamera(osan,input).camera,b);
  assert.equal(nearbyCamera(osan,[a,b,{...b,name:"[국도1]교차로 B",id:"e"}]).camera,a);
});
