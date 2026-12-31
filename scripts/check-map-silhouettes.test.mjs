// node --experimental-strip-types --test scripts/check-map-silhouettes.test.mjs
import test from "node:test";
import assert from "node:assert/strict";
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
