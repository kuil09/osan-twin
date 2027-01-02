// node --experimental-strip-types --test scripts/check-map-silhouettes.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { martModel } from "../src/lib/map/mart-model.ts";
import { busGeometry, facilityGeometry } from "../src/lib/map/miniatures.ts";

for (const mobile of [true,false]) {
  test(`마을버스·시내버스 및 약국·의원은 색을 빼도 구분된다 (${mobile?"mobile":"desktop"})`,()=>{
    // Compare only geometry. Repainting an existing shape must not pass.
    const shuttle=busGeometry(0xffffff,mobile,true);
    const bus=busGeometry(0xffffff,mobile,false);
    const pharmacy=facilityGeometry("pharmacy",mobile);
    const clinic=facilityGeometry("clinic",mobile);
    for (const mesh of [shuttle,bus,pharmacy,clinic]) {
      mesh.computeBoundingBox();
      assert.ok(mesh.boundingBox.max.y>0);
      assert.ok(mesh.index.count>0);
    }
    const length=mesh=>mesh.boundingBox.max.x-mesh.boundingBox.min.x;
    assert.ok(length(shuttle)<length(bus)*.9);
    assert.equal(shuttle.boundingBox.min.y,bus.boundingBox.min.y);
    assert.ok(shuttle.index.count<bus.index.count);
    assert.ok(pharmacy.index.count<clinic.index.count);

    // For the pharmacy the area high above the flat roof is occupied
    // only by the capsule. The longer clinic ridge runs front to back.
    const ridgeDepth=mesh=>{
      const a=mesh.attributes.position;
      let lo=Infinity,hi=-Infinity;
      for (let i=0;i<a.count;i++) if (a.getY(i)>1.36){
        lo=Math.min(lo,a.getZ(i));
        hi=Math.max(hi,a.getZ(i));
      }
      return hi-lo;
    };
    assert.ok(ridgeDepth(pharmacy)>0 && ridgeDepth(pharmacy)<.55);
    assert.ok(ridgeDepth(clinic)>1);
  });
}

function wheelVisibility(parts,wheel,phi,theta) {
  // Count the visible fraction against the tyre on its own. A concentric hub
  // belongs to the wheel. The basket, rail and roof count as obstructions.
  const camera = new THREE.OrthographicCamera(-10,10,10,-10,1,600);
  camera.position.setFromSphericalCoords(300,phi,theta).add(wheel.position);
  camera.lookAt(wheel.position);
  camera.updateMatrixWorld();
  const ray = new THREE.Raycaster();
  let total=0, visible=0;
  for (let x=-5;x<=5;x++) for (let y=-5;y<=5;y++) {
    ray.setFromCamera({x:x/5,y:y/5},camera);
    if (!ray.intersectObject(wheel,false).length) continue;
    total++;
    const hit = ray.intersectObjects(parts,false)[0].object;
    if (hit.geometry===wheel.geometry && Math.abs(hit.position.x-wheel.position.x)<1 &&
        Math.abs(hit.position.y-wheel.position.y)<1 && Math.abs(hit.position.z-wheel.position.z)<8) visible++;
  }
  return total ? visible/total : 0;
}

test("대형마트 3곳은 입구가 다르고 카트 바퀴가 지붕에 닿아 양쪽에서 보인다", () => {
  // Match publicModels' geometry and Euler order without using paint.
  const box = new RoundedBoxGeometry(1,1,1,1,.16), bead = new THREE.SphereGeometry(.5,14,10);
  const profiles = new Map();
  for (const id of ["emart-osan", "lottemart-osan", "homeplus-osan"]) {
    const parts = [], bounds = new THREE.Box3();
    const add = geometry => (...args) => {
      const [x,y,z,w,h,d,,roll=0,yaw=0,pitch=0] = args;
      const mesh = new THREE.Mesh(geometry);
      mesh.position.set(x,y,z);
      mesh.rotation.set(pitch,yaw,roll);
      mesh.scale.set(w,h,d);
      bounds.expandByObject(mesh);
      parts.push(mesh);
    };
    martModel(id,add(box),add(bead),id==="homeplus-osan");
    const size = bounds.getSize(new THREE.Vector3());
    assert.ok(Math.abs(size.x-186)<.01 && Math.abs(size.z-144)<.01,id+" 받침 범위");

    // Compare front relief below the trolley so a repaint or tiny ornament
    // alone cannot pass for a different building.
    const ray = new THREE.Raycaster(), profile = [];
    ray.ray.direction.set(0,0,-1);
    for (let x=-78;x<=78;x+=6) for (let y=18;y<80;y+=6) {
      ray.ray.origin.set(x,y,150);
      profile.push(ray.intersectObjects(parts,false)[0]?.point.z ?? -100);
    }
    for (const [other,prev] of profiles) {
      const different = profile.filter((z,i)=>Math.abs(z-prev[i])>2).length;
      assert.ok(different>profile.length*.05,`${id} / ${other} 외관 차이 ${different}/${profile.length}`);
    }
    profiles.set(id,profile);

    const wheels = parts.filter(m=>m.geometry===bead && Math.abs(m.position.y-90.5)<4 &&
      Math.abs(m.scale.y-17)<2 && Math.abs(m.scale.x-m.scale.y)<1);
    assert.equal(wheels.length,4,id+" 카트 바퀴");
    for (const side of [-1,1]) {
      const pair = wheels.filter(m=>side*m.position.z>0);
      assert.equal(pair.length,2,id+" 면당 두 바퀴");
      assert.ok(Math.abs(pair[0].position.x-pair[1].position.x)>pair[0].scale.x,id+" 바퀴 좌우 간격");
    }
    const building = parts.filter(m=>m.position.y<86);
    for (const wheel of wheels) {
      const {x,z} = wheel.position;
      ray.ray.origin.set(x,200,z);
      ray.ray.direction.set(0,-1,0);
      const top = ray.intersectObjects(building,false)[0]?.point.y;
      const bottom = new THREE.Box3().setFromObject(wheel).min.y;
      assert.ok(Math.abs(top-82)<.1 && Math.abs(bottom-top)<.1,`${id} (${x},${z}) 지붕 ${top} · 바퀴 바닥 ${bottom}`);
      for (const [phi,angle] of [[.74,-.42],[.74,.42],[.39,0]]) {
        const fraction = wheelVisibility(parts,wheel,phi,angle+(z<0 ? Math.PI : 0));
        assert.ok(fraction>=.75,`${id} (${x},${z}) 시점 ${phi}/${angle} 바퀴 노출 ${fraction}`);
      }
    }
  }
});
