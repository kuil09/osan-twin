// node --experimental-strip-types --test scripts/check-village-bus.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import * as THREE from "three";
import { busGeometry } from "../src/lib/map/miniatures.ts";

const village = 0x329b78, city = 0xe9704f;
const vector = (x,y,z) => new THREE.Vector3(x,y,z);

for (const mobile of [false, true]) {
  const device = mobile ? "mobile" : "desktop";
  const size = mobile ? 44 / 30 : 1;

  test(`마을버스 외곽·접지·인스턴스 예산과 시내버스 기본형 유지 (${device})`, t => {
    const shuttle = busGeometry(village, mobile, true);
    const regular = busGeometry(city, mobile);
    const explicit = busGeometry(city, mobile, false);
    t.after(() => [shuttle,regular,explicit].forEach(g => g.dispose()));
    for (const g of [shuttle, regular]) {
      g.computeBoundingBox();
      const { min, max } = g.boundingBox;
      const lengths = [min.x, max.x, min.y, max.y, min.z, max.z].map(n => n / size);
      const expected = [g === shuttle ? -12 : -15, g === shuttle ? 12.787 : 15.984, -9.5, 8.75, -9.4, 9.4];
      lengths.forEach((v,i) => assert.ok(Math.abs(v - expected[i]) < .01));
    }
    assert.deepEqual(regular.index.array, explicit.index.array);
    for (const key of ["position","normal","color"]) {
      assert.deepEqual(regular.attributes[key].array, explicit.attributes[key].array);
      const attribute = shuttle.attributes[key];
      assert.equal(attribute.count, shuttle.attributes.position.count);
      assert.ok(attribute.array.every(Number.isFinite));
    }
    // One draw per fleet, with no more triangles or vertices than the old shuttle.
    assert.equal(shuttle.groups.length, 0);
    assert.ok(shuttle.index.count / 3 <= 1520);
    assert.ok(shuttle.attributes.position.count <= 3860);
  });

  test(`기본 지도 시점과 회전 후에도 행선판·앞유리·문·바퀴가 같은 차량을 선택한다 (${device})`, t => {
    const geometry = busGeometry(village, mobile, true);
    const material = new THREE.MeshBasicMaterial({ vertexColors: true });
    const buses = new THREE.InstancedMesh(geometry, material, 2);
    t.after(() => { buses.dispose(); geometry.dispose(); material.dispose(); });
    const turned = new THREE.Matrix4().makeRotationY(Math.PI / 2).setPosition(70, 0, 0);
    buses.setMatrixAt(0, new THREE.Matrix4());
    buses.setMatrixAt(1, turned);
    const { color } = geometry.attributes;
    function pick(point, from, instance = 0) {
      const transform = new THREE.Matrix4();
      buses.getMatrixAt(instance, transform);
      const target = point.multiplyScalar(size).applyMatrix4(transform);
      const direction = from.clone().transformDirection(transform).negate();
      const origin = target.clone().addScaledVector(direction, -50);
      const hit = new THREE.Raycaster(origin, direction).intersectObject(buses)[0];
      assert.equal(hit?.instanceId, instance);
      return new THREE.Color().fromBufferAttribute(color, hit.face.a).getHex();
    }
    const camera = new THREE.Vector3().setFromSphericalCoords(1, mobile ? .9 : .98, -.42);
    const front = vector(1,0,0), right = vector(0,0,1);
    const visor = pick(vector(8.45,8.75,0), camera);
    assert.equal(visor, 0xffbd39);
    assert.equal(pick(vector(0,0,7), camera), visor);
    assert.equal(pick(vector(10,2.5,8.6), front), visor);
    assert.equal(pick(vector(-7,-6.2,9.4), right), visor);
    assert.equal(pick(vector(0,0,-8.5), vector(0,0,-1)), 0x365471);
    assert.equal(pick(vector(11.8,1,0), front, 1), 0x365471);
    assert.equal(pick(vector(11.8,7.25,0), front, 1), 0xffed93);
    assert.equal(pick(vector(11.8,-3.66,3.84), front, 1), 0xffed93);
  });
}
