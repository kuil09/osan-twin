import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { sampleTerrain, type TerrainGrid, type Projector } from "./project";

type Site = { name: string; lon: number; lat: number; model: string };
type Part = [number, number, number, number, number, number, number, number, number, number];
const models = new Set(["arboretum", "health", "post", "education", "museum", "memorial", "sports", "mart", "grocery"]);

// Symbolic landmarks. All sites share one instanced draw per primitive.
export function publicModels(terrain: TerrainGrid, project: Projector, sites: ReadonlyArray<Site>) {
  const pins: { name: string; point: THREE.Vector3; kind: "civic" }[] = [];
  const blocks: Part[] = [], beads: Part[] = [], rings: Part[] = [];
  const cream = 0xfff1cb, navy = 0x203a56, sky = 0x83dbea, blue = 0x2673bf;
  const red = 0xe94435, gold = 0xffba2e, teal = 0x0a958c, pine = 0x237750, grass = 0x83c957;
  for (const { name, lon, lat, model } of sites) {
    if (!models.has(model) || !Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const y = sampleTerrain(terrain, lon, lat);
    if (y == null) continue;
    const { x, z } = project.xz(lon, lat);
    const scale = model === "arboretum" ? 1 : model === "health" || model === "sports" || model === "museum" ? 0.57 : 0.74;
    const add = (parts: Part[]) =>
      (dx: number, dy: number, dz: number, w: number, h: number, d: number, paint: number,
        roll = 0, yaw = 0, pitch = 0) => {
        parts.push([x + dx*scale, y + dy*scale, z + dz*scale, w*scale, h*scale, d*scale, paint, roll, yaw, pitch]);
      };
    const box = add(blocks), bead = add(beads), ring = add(rings);
    const tree = (dx: number, dz: number, h: number, tone: number) => {
      box(dx, 31 + h * .23, dz, 8, h * .6, 8, 0x865238);
      bead(dx, 31 + h * .67, dz, h * .58, h * .76, h * .6, tone);
      bead(dx - h * .15, 31 + h * .8, dz + 2, h * .31, h * .4, h * .34, 0x96d54a);
    };
    const sides = [-1, 1];
    const garden = model === "arboretum" || model === "memorial";
    pins.push({ name, point: new THREE.Vector3(x, y + scale * (model === "memorial" ? 184 : 165), z), kind: "civic" });
    if (garden) {
      bead(0, 7, 0, 258, 41, 207, pine);
      bead(0, 17, 0, 251, 36, 201, grass);
      for (const s of sides) {
        tree(s * 91, -28, 61, pine);
        tree(s * 64, -51, 83, 0x26995f);
        tree(s * 95, 8, 45, 0x49a652);
      }
      if (model === "arboretum") {
        // Ribbed glass rotunda, paired growing houses, flower beds and a winding walk.
        for (const dx of [-48, 48, 0]) {
          const size = dx === 0 ? 103 : 64;
          const dz = dx === 0 ? -9 : 0;
          bead(dx, 42, dz, size, size * 1.28, size, dx === 0 ? 0x48caca : sky);
          for (let i = 0; i < 4; i++) ring(dx, 42, dz, size, size * 1.28, size, cream, 0, i * Math.PI / 4);
          ring(dx, 43, dz, size, size, size, teal, 0, 0, Math.PI / 2);
        }
        box(0, 48, 42, 32, 36, 15, cream);
        box(0, 48, 50, 22, 28, 7, navy);
        bead(0, 108, -9, 17, 12, 17, gold);
        for (let i = 0; i < 5; i++) {
          bead(Math.sin(i) * 6, 32 - i * 1.6, 56 + i * 9, 23, 6, 11, cream);
          for (const s of sides) {
            const dx = s * (33 + i * 10), dz = 66 - i * 6;
            bead(dx, 32, dz, 16, 12, 16, pine);
            bead(dx, 38, dz, 12, 10, 12, [gold, 0xff76ae, red][i % 3]);
          }
        }
      } else {
        // Stepped stone base, paired tapered pylons and a gilded flame.
        for (let i = 0; i < 4; i++) box(0, 35 + i * 7, 0, 130 - i * 17, 10, 104 - i * 13, i % 2 ? cream : 0x879aae);
        for (const s of sides) {
          box(s * 12, 104, -5, 21, 92, 30, 0xece2cc, s * .085);
          box(s * 32, 77, 0, 16, 41, 23, navy, -s * .34);
        }
        box(0, 86, 12, 29, 29, 5, navy);
        ring(0, 86, 16, 20, 20, 31, gold);
        bead(0, 154, -5, 17, 27, 16, gold, -.27);
        bead(0, 150, 3, 10, 16, 8, red);
      }
      continue;
    }

    const paint = model === "mart" ? 0xec6233 : model === "grocery" ? 0x499c3b :
      model === "health" ? teal : model === "post" ? red :
      model === "education" ? blue : model === "sports" ? 0x514bb8 : 0xb95b37;
    box(0, 10, 0, 186, 30, 144, navy);
    box(0, 26, 0, 180, 11, 139, 0xe5ccb0);
    box(0, 65, -11, 148, 72, 89, cream);
    box(0, 102, -11, 161, 15, 102, paint);
    box(0, 109, -11, 138, 8, 86, paint);
    box(0, 52, 34, 45, 47, 14, navy);
    box(0, 77, 38, 58, 10, 29, paint);
    for (const s of sides) {
      box(s * 10, 51, 42, 16, 35, 5, sky);
      for (const dx of [37, 59]) {
        if (model === "museum") {
          box(s * dx, 62, 39, 13, 61, 17, 0xffdfa2);
          box(s * dx, 90, 39, 18, 10, 21, cream);
        } else {
          for (const dy of [52, 79]) {
            box(s * dx, dy, 34, 17, 21, 8, navy);
            box(s * dx, dy + 2, 38, 13, 13, 4, sky);
          }
        }
      }
      tree(s * 73, 48, 33, pine);
    }
    if (model === "mart") {
      // Raised enamel sign with a shopping trolley and two round wheels.
      box(0, 120, 27, 98, 57, 16, navy);
      box(0, 120, 35, 89, 49, 7, gold);
      box(-23, 125, 40, 6, 31, 6, navy, .31);
      box(-33, 138, 40, 15, 6, 6, navy);
      box(3, 122, 40, 47, 21, 7, navy);
      for (const dx of [-13, 0, 13]) box(dx, 123, 44, 6, 11, 4, gold);
      for (const dx of [-13, 17]) bead(dx, 105, 40, 12, 12, 7, navy);
    } else if (model === "grocery") {
      // Striped shop awning, slatted fruit crates and a rooftop apple.
      for (let i = -4; i <= 4; i++) {
        const dye = i % 2 ? cream : paint;
        box(i * 14, 75, 46, 15, 9, 30, dye, 0, 0, .24);
        bead(i * 14, 69, 60, 16, 14, 9, dye);
      }
      for (const s of sides) {
        box(s * 42, 37, 54, 34, 14, 22, 0xa9552b);
        box(s * 42, 39, 65, 35, 5, 4, 0xeeac56);
        for (const dx of [-10, 0, 10]) {
          bead(s * 42 + dx, 46, 55, 11, 12, 12, s < 0 ? gold : red);
        }
        bead(s * 9, 122, 17, 34, 39, 33, red, s * -.23);
      }
      box(0, 142, 17, 6, 17, 6, 0x764221, -.28);
      bead(12, 145, 17, 25, 12, 15, grass, .45);
    } else if (model === "health") {
      bead(0, 112, 34, 63, 63, 21, cream);
      box(0, 112, 46, 43, 14, 9, red);
      box(0, 112, 46, 14, 43, 9, red);
    } else if (model === "post") {
      box(0, 119, 27, 78, 47, 15, cream);
      for (const s of sides) box(s * 17, 127, 36, 43, 6, 5, red, s * .55);
      box(-46, 48, 57, 21, 35, 16, red);
      box(-46, 57, 66, 15, 4, 4, navy);
    } else if (model === "education") {
      for (const s of sides) {
        box(s * 22, 116, 5, 49, 9, 53, navy, s * .24);
        box(s * 21, 124, 5, 43, 12, 49, cream, s * .24);
        for (const dz of [-7, 3, 13]) box(s * 21, 130, dz, 28, 2, 4, 0xc48b56, s * .24);
      }
      box(0, 119, 30, 7, 23, 5, red);
    } else if (model === "museum") {
      for (const s of sides) box(s * 37, 118, -11, 90, 13, 108, paint, -s * .28);
      bead(0, 109, 44, 38, 38, 11, gold);
      bead(0, 109, 50, 23, 23, 6, cream);
    } else {
      bead(0, 112, -10, 145, 46, 92, sky);
      bead(0, 114, 36, 52, 52, 52, 0xff842a);
      for (const yaw of [0, Math.PI / 2]) ring(0, 114, 36, 52, 52, 45, navy, 0, yaw);
      ring(0, 114, 36, 52, 52, 45, navy, 0, 0, Math.PI / 2);
    }
  }

  const meshes: THREE.Mesh[] = [];
  function batch(parts: Part[], geometry: () => THREE.BufferGeometry) {
    if (!parts.length) return;
    const mesh = new THREE.InstancedMesh(geometry(), new THREE.MeshStandardMaterial({ roughness: .8 }), parts.length);
    const matrix = new THREE.Matrix4(), size = new THREE.Vector3(), color = new THREE.Color(), rotation = new THREE.Euler();
    parts.forEach(([x, y, z, w, h, d, paint, roll, yaw, pitch], i) => {
      matrix.makeRotationFromEuler(rotation.set(pitch, yaw, roll)).scale(size.set(w, h, d)).setPosition(x, y, z);
      mesh.setMatrixAt(i, matrix);
      mesh.setColorAt(i, color.setHex(paint));
    });
    meshes.push(mesh);
  }
  batch(blocks, () => new RoundedBoxGeometry(1, 1, 1, 1, .16));
  batch(beads, () => new THREE.SphereGeometry(.5, 14, 10));
  batch(rings, () => new THREE.TorusGeometry(.5, .023, 6, 24));
  return { meshes, pins };
}
