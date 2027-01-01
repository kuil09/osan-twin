// node --experimental-strip-types --test scripts/check-camera-points.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import points from "../src/lib/map/traffic-cameras.json" with {type:"json"};

registerHooks({resolve(id, ctx, next) {
  return next(id === "../format" ? "../format.ts" : id, ctx);
}});
const {matchCamera, cameraViewer} = await import("../src/lib/map/camera-points.ts");
const point = slug => points.items.find(p => p.slug === slug);
const osan = point("osan");
const stream = (local, name=local.itsName ?? local.name, id=local.slug) => Object.freeze({
  id, name, provider:"테스트", lat:local.lat, lon:local.lon,
});
const all = Object.freeze(points.items.map(p=>stream(p)));

test("지도 19곳의 공개 재생 주소는 고유하고 선택한 지점의 플레이어를 직접 가리킨다",()=>{
  const ids={"osan-ic":17358,osan:115,seorang:1002,"seo-osan-jc":1003,"segyo-tunnel-2":3530,
    "jigot-bridge":1394,"osan-rest-area":1599,"north-osan-ic":1387,unam:17359,
    stadium:8562,segyo:8560,gyeongwon:3673,"busan-dong":1265,"won-dong":1267,
    "seo-osan-tollgate":1004,"annyeong-ic":1498,"segyo-underpass-2":3531,
    "segyo-underpass-3":3532,"pilbong-tunnel":5392};
  assert.equal(all.length,19);
  assert.equal(new Set(points.items.map(p=>p.id)).size,19);
  assert.equal(new Set(points.items.filter(p=>p.itsName).map(p=>p.itsName)).size,17);
  assert.equal(new Set(points.items.map(cameraViewer)).size,all.length);
  for (const [i,p] of points.items.entries()) {
    assert.equal(matchCamera(p, all), all[i]);
    const address=new URL(cameraViewer(p));
    assert.equal(address.origin,"https://mylink.kr");
    assert.equal(address.pathname,"/cctv/"+ids[p.slug]);
    assert.equal(address.search,"");
    assert.equal(address.hash,p.road==="시내 교차로"?"#cctv-gits-"+p.viewerId:"#cctv-hls-video");
    assert.equal(matchCamera(p,all.filter((_,ix)=>ix!==i)),undefined);
  }
});

test("경부선과 제2순환선의 확인된 접두사만 허용하고 방향·숫자·IC를 유지한다",()=>{
  for (const [slug,name] of [
    ["osan","[경부선]오산"],["osan-rest-area","[경부고속도로] 오산 졸음쉼터"],
    ["north-osan-ic","[제2순환선] 북 오산 ic"],["seo-osan-jc","[평택화성선] 서오산분기점"],
    ["segyo-tunnel-2","[제2순환선] 세교터널(서오산)2"],["stadium","[국도 1호선] 오산 오산운동장사거리"],
  ]) {
    const p=point(slug);
    const a={...stream(p,name),lat:p.lat+.00045};
    assert.equal(matchCamera(p,[a]),a);
  }
  for (const [slug,names] of [
    ["osan",["오산IC","북오산IC","[국도1]오산","[제2순환선]오산","[경부선]오산(서울)","오산휴게소"]],
    ["osan-ic",["오산","북오산IC","[경부선]오산IC"]],
    ["seo-osan-jc",["[평택화성선] 서오산영업소","[제2순환선] 서오산분기점"]],
    ["segyo",["[국도1] 세교터널","[제2순환선] 오산 세교동"]],
    ["pilbong-tunnel",["[수도권제2순환선(봉담동탄)] 필봉산터널(동탄)"]],
    ["segyo-tunnel-2",["세교지하차도2","세교지하차도3","세교터널(동탄)2","세교터널(서오산)1","세교터널","[경부선]세교터널(서오산)2"]],
  ]) {
    const p=point(slug);
    for(const name of names)assert.equal(matchCamera(p,[stream(p,name)]),undefined,name);
  }
});

test("모호한 후보·위치 오류·거리 초과는 재생하지 않고 동일 이름을 우회 추천하지 않는다",()=>{
  const a=stream(osan),b=stream(osan,"[경부선] 오 산","b");
  for(const rows of [[],[a,b],[{...a,lat:NaN}],[{...a,lat:a.lat+.001}],[{...a,lon:a.lon+.004}]]){
    assert.equal(matchCamera(osan,rows),undefined);
  }
});

test("오산IC와 오산나들목은 양쪽 이름이나 거리가 비슷해도 서로 대체하지 않는다",()=>{
  const interchange=point("osan-ic");
  assert.equal(matchCamera(interchange,[stream(osan)]),undefined);
  assert.equal(matchCamera(osan,[stream(interchange)]),undefined);
  assert.notEqual(cameraViewer(interchange),cameraViewer(osan));
});

test("세교 카메라의 실제 재생 화면을 따르며 33m 떨어진 이웃이나 반대편을 사용하지 않는다",()=>{
  const cases = [
    ["segyo-tunnel-2", "세교지하차도1", "[제2순환선] 세교터널(서오산)2",127.045,37.18,3530],
    ["segyo-underpass-2", "세교지하차도2", "[제2순환선] 세교터널(동탄)",127.048,37.1811,3531],
    ["segyo-underpass-3", "세교지하차도3", "[제2순환선] 세교방음터널2(봉담)",127.045,37.1803,3532],
  ];
  const cameras = cases.map(([slug,,name,lon,lat])=>({...stream(point(slug),name),lon,lat}));
  for (const [slug,label,,,,viewerId] of cases) {
    const p=point(slug);
    assert.equal(p.name,label);
    assert.equal(p.viewerId,viewerId);
    assert.equal(matchCamera(p,cameras)?.id,slug);
    assert.equal(matchCamera(p,cameras.filter(v=>v.id!==slug)),undefined);
  }
});

test("국토부가 내린 대표 좌표와 도로명에 연결되며 지점 하나를 다른 위치로 복제하지 않는다",()=>{
  const rows=[
    ["osan","[경부선] 오산",127.084,37.1422],
    ["seorang","[제2순환선] 오산 서랑동",127.013,37.1706],
    ["seo-osan-jc","[평택화성선] 서오산분기점",126.998,37.1764],
    ["osan-rest-area","[경부선] 오산졸음쉼터",127.087,37.1576],
    ["north-osan-ic","[제2순환선] 북오산IC",127.06,37.1839],
    ["jigot-bridge","[제2순환선] 오산지곶교",127.028,37.1739],
  ];
  for(const [slug,name,lon,lat] of rows){
    const c={...stream(point(slug),name),lon,lat};
    assert.deepEqual(points.items.filter(p=>matchCamera(p,[c])).map(p=>p.slug),[slug]);
    assert.equal(matchCamera(point(slug),[c,{...c,id:"별도 촬영 방향"}]),undefined);
  }
});
