// node --experimental-strip-types --test scripts/check-district-floor.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import * as THREE from "three";
import { clay } from "claymation/kit";
import { createDistrictFloor } from "../src/lib/map/district-floor.ts";
import { makeProjector } from "../src/lib/map/project.ts";

const data = name => JSON.parse(readFileSync(new URL(`../data/${name}.json`, import.meta.url), "utf8"));

test("인접한 행정동은 다른 색을 쓰고 바닥 두 재질은 하나의 텍스처를 공유한다", t => {
  const terrain = data("terrain");
  const dongs = data("dong_stats");
  const fills = [];
  let strokes = 0;
  const context = {
    fill(path, rule) {
      assert.equal(rule, "evenodd");
      fills.push(this.fillStyle);
    },
    stroke() { strokes++; },
  };
  globalThis.document = { createElement: () => ({ getContext: () => context }) };
  globalThis.Path2D = class {
    moveTo() {}
    lineTo() {}
    closePath() {}
    addPath() {}
  };
  t.after(() => {
    delete globalThis.document;
    delete globalThis.Path2D;
  });

  const meshes = [0, 1].map(() => new THREE.Mesh(new THREE.BufferGeometry(), clay(0xffffff, { vertexColors: true })));
  const original = meshes.map(mesh => mesh.material.onBeforeCompile);
  const floor = createDistrictFloor(dongs, terrain, makeProjector(terrain.bounds), ...meshes);
  assert.equal(fills.length, 8);
  assert.equal(new Set(fills).size, 4);
  assert.equal(strokes, 1);
  const rings = dongs.features.map(feature => new Set(feature.geometry.coordinates[0][0].map(p => p.join(","))));
  for (const [i, ring] of rings.entries()) {
    for (let j = 0; j < i; j++) {
      if (Array.from(ring).filter(point => rings[j].has(point)).length >= 2) {
        assert.notEqual(fills[i], fills[j], dongs.features[i].properties.name + "/" + dongs.features[j].properties.name);
      }
    }
  }

  const programs = meshes.map(({ material }) => {
    const shader = { ...THREE.ShaderLib.physical, uniforms: {} };
    material.onBeforeCompile(shader);
    assert.ok(shader.uniforms.uClayDetail);
    assert.match(shader.fragmentShader, /texture2D\(districtMap/);
    return shader.uniforms;
  });
  const texture = programs[0].districtMap.value;
  assert.equal(texture, programs[1].districtMap.value);
  assert.equal(texture.flipY, false);
  const strength = programs[0].districtStrength.value;
  assert.ok(strength > 0 && strength < 1);
  floor.setVisible(false);
  for (const program of programs) assert.equal(program.districtStrength.value, 0);
  floor.setVisible(true);
  for (const program of programs) assert.equal(program.districtStrength.value, strength);
  let disposed = 0;
  texture.addEventListener("dispose", () => disposed++);
  floor.dispose();
  assert.equal(disposed, 1);
  meshes.forEach(({ material }, i) => assert.equal(material.onBeforeCompile, original[i]));
});
