// node --experimental-strip-types --test scripts/check-camera.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import * as THREE from "three";
import { makeProjector, sampleTerrain } from "../src/lib/map/project.ts";

registerHooks({
  resolve(specifier, context, next) {
    return specifier === "./project" && context.parentURL?.endsWith("/map/camera.ts")
      ? next("./project.ts", context) : next(specifier, context);
  },
});
const { placeMapCamera, handleMapKey, homeViewOffset, trafficCameraView } = await import("../src/lib/map/camera.ts");
const terrain = JSON.parse(readFileSync(new URL("../data/terrain.json", import.meta.url), "utf8"));
const project = makeProjector(terrain.bounds);
const point = (lon, lat) => {
  const { x, z } = project.xz(lon, lat);
  return new THREE.Vector3(x, 0, z);
};

test("독산성과 세마대지, 오산역의 지면이 확대·회전 후에도 화면 한가운데에 있다", () => {
  for (const [lon, lat] of [[127.019, 37.1828], [127.06671, 37.14547]]) {
    const target = point(lon, lat);
    const landmark = target.clone().setY(sampleTerrain(terrain, lon, lat));
    for (const radius of [180, 300, 920, 5400]) for (const phi of [.28, .9, .98, 1.25]) {
      const camera = new THREE.PerspectiveCamera(38, phi === .9 ? .56 : 1.6, 2, 40000);
      for (const theta of [-.42, 0, 1.57, Math.PI]) {
        placeMapCamera(camera, target, { radius, phi, theta }, terrain, project);
        const ndc = landmark.clone().project(camera);
        assert.ok(Math.abs(ndc.x) < 1e-6 && Math.abs(ndc.y) < 1e-6 && Math.abs(ndc.z) < 1);
        const ground = sampleTerrain(terrain, ...project.lonLat(camera.position.x, camera.position.z));
        if (ground != null) assert.ok(camera.position.y - ground > camera.near);
      }
    }
  }
});

test("급경사에서 최대한 확대해도 카메라가 높은 쪽 지면 위에 머문다", () => {
  const camera = new THREE.PerspectiveCamera(38, 1, 2, 40000);
  const orbit = { radius: 180, theta: 0, phi: 1.25 };
  const { west, east, south, north } = terrain.bounds;
  let raised = 0;
  for (let j = 0; j < terrain.rows; j++) for (let i = 0; i < terrain.cols; i++) {
    const target = point(west + i / (terrain.cols - 1) * (east - west), north - j / (terrain.rows - 1) * (north - south));
    placeMapCamera(camera, target, orbit, terrain, project);
    const ground = sampleTerrain(terrain, ...project.lonLat(camera.position.x, camera.position.z));
    if (ground == null) continue;
    if (target.y + orbit.radius * Math.cos(orbit.phi) < ground) raised++;
    assert.ok(camera.position.y - ground > camera.near);
  }
  assert.ok(raised > 0, "지형 아래에 카메라가 놓였던 지점을 실제로 검사");
});

test("키보드로 옮긴 좌표를 매번 전달하고 Home은 최초 좌표로 복원한다", () => {
  const origin = point(127.06671, 37.14547), target = origin.clone();
  const orbit = { theta: Math.PI / 2, phi: .98, radius: 920 };
  const saved = [];
  let prevented = 0;
  const press = (key, modifiers = {}) => handleMapKey(
    { key, preventDefault: () => prevented++, ...modifiers }, target, orbit,
    () => target.copy(origin), () => saved.push(project.lonLat(target.x, target.z)),
  );
  press("ArrowUp");
  press("ArrowRight");
  assert.equal(saved.length, 2);
  assert.deepEqual(saved[1], project.lonLat(target.x, target.z));
  assert.ok(saved[0][0] < 127.06671 && saved[1][1] > 37.14547);
  press("Home");
  assert.deepEqual(saved[2], project.lonLat(origin.x, origin.z));
  press("ArrowLeft", { altKey: true });
  press("Home", { ctrlKey: true });
  press("Enter");
  assert.equal(prevented, 3);
  assert.equal(saved.length, 3);
});

test("오산IC와 경부선 오산 지점은 재생 패널 밖에서 각각 선택할 수 있다", () => {
  const [a,b] = JSON.parse(readFileSync(new URL("../src/lib/map/traffic-cameras.json",import.meta.url),"utf8")).items
    .filter(row=>row.slug==="osan" || row.slug==="osan-ic")
    .map(({lon,lat})=>point(lon,lat).setY(sampleTerrain(terrain,lon,lat)+6));
  const orbit={theta:-.42,phi:.74,radius:730};
  for(const [w,h,panelW,panelH] of [[320,512,0,348],[390,788,0,536],[1280,744,500,0],[820,740,383,0]]){
    const camera=new THREE.PerspectiveCamera(38,w/h,2,40000);
    const dy=panelH ? Math.min(panelH,h*.66)/2-23 : 0;
    camera.setViewOffset(w,h,panelW/2,dy,w,h);
    const frame={width:w-panelW,height:h-panelH,centerY:h/2-dy,focal:h/(2*Math.tan(THREE.MathUtils.degToRad(19)))};
    const view=trafficCameraView(a,[{x:9000,z:9000},b],orbit,frame);
    assert.ok(view);
    assert.deepEqual(trafficCameraView(b,[a],orbit,frame),view);
    const center=new THREE.Vector3(view.x,0,view.z);
    placeMapCamera(camera,center,{...orbit,radius:view.radius},terrain,project);
    const xs=[a,b].map(p=>{
      const screen=p.clone().project(camera),x=(screen.x+1)*w/2,y=(1-screen.y)*h/2;
      assert.ok(x>58 && x<frame.width-58 && y>64 && y<frame.height-4,JSON.stringify({w,x,y,frame}));
      return x;
    });
    assert.ok(Math.abs(xs[0]-xs[1])>137);
    assert.equal(trafficCameraView(a,[],orbit,frame),undefined);
    assert.equal(trafficCameraView(a,[{x:9000,z:9000}],orbit,frame),undefined);
  }
});

test("우리집 투영은 요약·도로·메뉴가 가리는 영역을 피해도 실제 지면 위치를 가리킨다",()=>{
  const box=(left,top,right,bottom)=>({left,top,right,bottom});
  for(const [w,h,panels] of [
    [320,423,[box(12,70,308,235),box(163,270,308,322),box(12,338,308,413)]],
    [568,263,[box(12,12,318,167),box(350,12,556,64),box(405,75,556,127),box(12,178,556,253)]],
    [375,657,[box(12,70,363,269),box(178,498,363,554),box(12,563,363,647)]],
  ]) {
    const {dx,dy}=homeViewOffset(w,h,panels);
    const camera=new THREE.PerspectiveCamera(45,w/h,1,1000);
    camera.position.set(0,125,125);
    camera.lookAt(0,0,0);
    camera.updateMatrixWorld();
    camera.setViewOffset(w,h,dx,dy,w,h);
    const p=new THREE.Vector3().project(camera);
    const x=w*(1+p.x)/2,y=h*(1-p.y)/2;
    assert.ok(Math.abs(x+dx-w/2)<.001 && Math.abs(y+dy-h/2)<.001);
    for(const b of panels) assert.ok(x+32<=b.left || x-32>=b.right || y+5<=b.top || y-87>=b.bottom);
  }
  assert.deepEqual(homeViewOffset(1440,880,[box(12,72,445,240)]),{dx:0,dy:0});
});
