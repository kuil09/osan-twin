import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { sampleTerrain, type TerrainGrid, type Projector } from "./project";

import type { Site } from "./sites";
import type { MarkerRecord } from "./meshes";
import { siteActivity } from "./site-status";

type Anchor = {
  site: Site;
  record: MarkerRecord;
  pin: THREE.Vector3;
  height: number;
  x: number;
  z: number;
  scale: number;
  tone: string;
  moved: boolean;
  recolor: boolean;
};
type Part = [Anchor, number, number, number, number, number, number, number, number, number, number];
const models = new Set(["arboretum", "health", "post", "education", "museum", "memorial", "sports", "mart", "grocery", "vet"]);

// Symbolic landmarks. All sites share one instanced draw per primitive.
export function publicModels(terrain: TerrainGrid, project: Projector, sites: ReadonlyArray<Site>) {
  const pins: { name: string; point: THREE.Vector3; kind: "civic" }[] = [];
  const blocks: Part[] = [], beads: Part[] = [], rings: Part[] = [];
  const cream = 0xfff1cb, navy = 0x203a56, sky = 0x83dbea, blue = 0x2673bf;
  const red = 0xe94435, gold = 0xffba2e, teal = 0x0a958c, pine = 0x237750, grass = 0x83c957;
  const anchors: Anchor[] = [];
  const siteRecords: MarkerRecord[] = [];
  for (const site of sites) {
    const { id, name, lon, lat, model } = site;
    if (!models.has(model) || !Number.isFinite(lon) || !Number.isFinite(lat)) continue;
    const y = sampleTerrain(terrain, lon, lat);
    if (y == null) continue;
    const { x, z } = project.xz(lon, lat);
    const garden = model === "arboretum" || model === "memorial";
    // The plinth spans 186 units. Match its actual half-width to the collision radius.
    const radius = model === "vet" ? 19 : model === "grocery" ? 30 : model === "mart" ? 34 :
      93 * (model === "health" || model === "sports" || model === "museum" ? .57 : .74);
    const scale = model === "arboretum" ? 1 : radius / 93;
    const record = { x, y, z, props: { id, kind: model, name, addr: site.address, radius } };
    if (!garden) siteRecords.push(record);
    const pin = new THREE.Vector3();
    pins.push({ name, point: pin, kind: "civic" });
    const anchor: Anchor = {
      site, record, pin, height: scale * (model === "memorial" ? 184 : 165),
      x, z, scale: 0, tone: "", moved: false, recolor: false,
    };
    anchors.push(anchor);
    const add = (parts: Part[]) =>
      (dx: number, dy: number, dz: number, w: number, h: number, d: number, paint: number,
        roll = 0, yaw = 0, pitch = 0) => {
        parts.push([anchor, dx*scale, dy*scale, dz*scale, w*scale, h*scale, d*scale, paint, roll, yaw, pitch]);
      };
    const box = add(blocks), bead = add(beads), ring = add(rings);
    const tree = (dx: number, dz: number, h: number, tone: number) => {
      box(dx, 31 + h * .23, dz, 8, h * .6, 8, 0x865238);
      bead(dx, 31 + h * .67, dz, h * .58, h * .76, h * .6, tone);
      bead(dx - h * .15, 31 + h * .8, dz + 2, h * .31, h * .4, h * .34, 0x96d54a);
    };
    const sides = [-1, 1];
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
      model === "vet" ? 0x0a9d99 : model === "health" ? teal : model === "post" ? red :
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
    } else if (model === "vet") {
      // A raised paw faces the overhead camera. A spaniel and first-aid badge
      // identify the clinic from street level, even in its muted closing colours.
      const white = 0xfff9e7, caramel = 0xf4ac5b, cocoa = 0x803f29;
      bead(0, 115, -1, 65, 19, 41, white);
      for (const s of sides) {
        bead(s * 13, 116, -38, 22, 18, 28, white, 0, s * .16);
        bead(s * 39, 116, -22, 20, 17, 26, white, 0, s * .5);
      }
      bead(0, 111, 39, 64, 55, 35, caramel);
      for (const s of sides) {
        bead(s * 31, 108, 40, 22, 44, 25, cocoa, s * .27);
        bead(s * 12, 115, 55, 7, 9, 6, navy);
        bead(s * 12 - 1, 117, 58, 2.5, 3, 2, white);
        bead(s * 6, 103, 55, 18, 14, 11, white);
      }
      bead(0, 97, 55, 9, 13, 7, 0xf56c78);
      bead(0, 108, 61, 10, 7, 6, navy);
      box(-48, 57, 46, 34, 34, 8, white);
      box(-48, 57, 51, 24, 8, 5, red);
      box(-48, 57, 51, 8, 24, 5, red);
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
  const updates: (() => void)[] = [];
  const later = new THREE.Color(0x829bae), closed = new THREE.Color(0x474f5b);
  function batch(parts: Part[], geometry: () => THREE.BufferGeometry) {
    if (!parts.length) return;
    const mesh = new THREE.InstancedMesh(geometry(), new THREE.MeshStandardMaterial({ roughness: .8 }), parts.length);
    mesh.userData.siteIds = parts.map(([anchor]) => anchor.site.id);
    const matrix = new THREE.Matrix4(), size = new THREE.Vector3(), color = new THREE.Color(), rotation = new THREE.Euler();
    updates.push(() => {
      let moved = false, recolor = false;
      parts.forEach(([a, dx, dy, dz, w, h, d, paint, roll, yaw, pitch], i) => {
        // Always transform pristine local offsets, even after multiple relayouts.
        if (a.moved) {
          const s = a.scale;
          matrix.makeRotationFromEuler(rotation.set(pitch, yaw, roll))
            .scale(size.set(w * s, h * s, d * s))
            .setPosition(a.x + dx * s, a.record.y + dy * s, a.z + dz * s);
          mesh.setMatrixAt(i, matrix);
          moved = true;
        }
        if (a.recolor) {
          color.setHex(paint);
          if (a.tone === "closed") color.lerp(closed, .89);
          else if (a.tone === "later") color.lerp(later, .73);
          mesh.setColorAt(i, color);
          recolor = true;
        }
      });
      if (moved) {
        mesh.instanceMatrix.needsUpdate = true;
        mesh.boundingBox = mesh.boundingSphere = null;
      }
      if (recolor && mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    });
    meshes.push(mesh);
  }
  batch(blocks, () => new RoundedBoxGeometry(1, 1, 1, 1, .16));
  batch(beads, () => new THREE.SphereGeometry(.5, 14, 10));
  batch(rings, () => new THREE.TorusGeometry(.5, .023, 6, 24));
  function syncSites(at: Date) {
    let dirty = false;
    for (const a of anchors) {
      const { props, x, y, z } = a.record;
      const drawX = Number(props.drawX ?? x), drawZ = Number(props.drawZ ?? z);
      const scale = Number(props.layoutScale ?? 1);
      const { model } = a.site;
      const tone = model === "mart" || model === "grocery" || model === "vet"
        ? siteActivity(a.site, at).tone : "unknown";
      a.moved = a.x !== drawX || a.z !== drawZ || a.scale !== scale;
      a.recolor = a.tone !== tone;
      if (a.moved) {
        a.x = drawX;
        a.z = drawZ;
        a.scale = scale;
        a.pin.set(drawX, y + a.height * scale, drawZ);
      }
      a.tone = tone;
      if (a.moved || a.recolor) dirty = true;
    }
    if (dirty) for (const update of updates) update();
  }
  syncSites(new Date());
  return { meshes, pins, siteRecords, syncSites };
}
