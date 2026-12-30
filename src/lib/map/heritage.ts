import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { sampleTerrain, type Projector, type TerrainGrid } from "./project";

type Pin = { name: string; point: THREE.Vector3; kind: "civic" };
type Part = [x: number, y: number, z: number, w: number, h: number, d: number, paint: number, pitch: number, roll: number];

// Symbolic miniatures at representative points, not surveyed footprints.
export function heritage(terrain: TerrainGrid, project: Projector) {
  const pins: Pin[] = [];
  const blocks: Part[] = [], beads: Part[] = [];
  const stone = 0xb5a995, ivory = 0xffedc4, pine = 0x168476, ink = 0x263857,
    vermilion = 0xc53c2a, gold = 0xffb938, jade = 0x47bfa1;
  function site(name: string, lon: number, lat: number, height: number) {
    const p = project.xz(lon, lat);
    const ground = sampleTerrain(terrain, lon, lat) ?? 0;
    pins.push({ name, kind: "civic", point: new THREE.Vector3(p.x, ground + height, p.z) });
    const part = (target: Part[]) =>
      (x: number, y: number, z: number, w: number, h: number, d: number, paint: number, pitch = 0, roll = 0) =>
        target.push([p.x + x, ground + y, p.z + z, w, h, d, paint, pitch, roll]);
    return { box: part(blocks), bead: part(beads) };
  }

  // Osaek Market customer centre, places.json pl-001. Five vaulted stalls, each
  // with a scalloped valance, a lamp and a different basket of produce.
  {
    const { box, bead } = site("오산오색시장", 127.07083, 37.15095, 149);
    box(0, 9, 0, 262, 29, 160, 0x92492c);
    box(0, 25, 0, 256, 13, 155, ivory);
    box(0, 60, -23, 237, 70, 75, 0x964322);
    const colors = [0xf34d3d, 0xff922e, 0xffce36, 0x28ae83, 0x4486de];
    colors.forEach((color, index) => {
      const x = (index - 2) * 47;
      box(x, 68, 17, 43, 57, 9, 0x43364a);
      box(x, 102, -11, 49, 43, 116, color);
      box(x, 92, 40, 49, 14, 43, color, 0.42);
      for (const dx of [-16, 0, 16]) {
        bead(x + dx, 84, 59, 17, 22, 14, dx ? color : ivory);
        bead(x + dx * 0.7, 57, 47, 13, 14, 14, colors[(index + 2) % 5]);
      }
      box(x, 43, 47, 43, 20, 29, 0xd4823c);
      box(x, 49, 47, 44, 6, 30, gold);
      box(x, 43, 63, 18, 9, 3, ivory);
      box(x, 109, 49, 7, 24, 6, ink);
      bead(x, 107, 54, 16, 19, 13, 0xffef97);
      box(x, 124, -10, 8, 5, 87, ivory);
    });
    for (const side of [-1, 1]) {
      box(side * 119, 63, 47, 9, 70, 10, vermilion);
      box(side * 119, 65, -53, 11, 77, 11, vermilion);
    }
  }

  // Both sites have three front bays. Keep the restored lookout open, and
  // distinguish Gwollisa by its closed doors and straight gabled roof.
  function hall(name: string, lon: number, lat: number, fort: boolean) {
    const { box, bead } = site(name, lon, lat, 169);
    box(0, 8, 0, 199, 41, 132, 0x847c76);
    box(0, 31, 0, 202, 12, 137, stone);
    box(0, 40, 0, 169, 8, 109, ivory);
    for (const x of [-66, -22, 22, 66]) {
      for (const z of [-37, 37]) {
        box(x, 48, z, 17, 12, 17, stone);
        box(x, 73, z, 11, 52, 11, vermilion);
        box(x, 95, z, 23, 10, 21, pine);
        box(x, 101, z, 15, 6, 28, gold);
      }
    }
    if (fort) {
      for (const side of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const x = side * (43 + 29 * i), z = 60 - i * i * 3;
          box(x, 18, z, 32, 44, 28, i % 2 ? stone : 0x998f88);
          box(x, 44, z, 23, 15, 23, 0xd6c8b2);
        }
      }
    } else {
      box(0, 71, 0, 133, 57, 73, vermilion);
      for (const x of [-44, 0, 44]) {
        for (const dx of [-8, 8]) {
          box(x + dx, 69, 38, 14, 40, 5, pine);
          box(x + dx, 76, 41, 9, 19, 3, ivory);
          bead(x + dx, 59, 42, 4, 4, 3, gold);
        }
      }
    }
    for (let i = 0; i < 3; i++) box(0, 18 + 7 * i, 80 - 8 * i, 56, 15, 19, stone);
    box(0, 105, 0, 175, 11, 110, pine);
    box(0, 112, 0, 189, 6, 117, jade);
    box(0, 100, 58, 44, 18, 6, ink);
    for (const x of [-11, 0, 11]) box(x, 100, 62, 6, 10, 3, gold);
    for (const sign of [-1, 1]) {
      box(0, 128, sign * 31, 196, 10, 75, ink, sign * 0.46);
      for (let j = -8; j <= 8; j++) {
        const rise = fort ? 10 * Math.pow(j / 8, 4) : 0;
        box(j * 11.5, 133 + rise / 2, sign * 32, 12, 10, 76,
          j % 2 ? 0x394e6a : 0x486382, sign * (0.46 - rise / 76));
        bead(j * 11.5, 116 + rise, sign * 66, 11, 10, 8, ink);
      }
      bead(sign * 92, 156, 0, 13, 18, 15, ink);
    }
    box(0, 149, 0, 195, 14, 16, ink);
  }
  // Doksanseong / Semadae visitor coordinate and AKS Gwollisa coordinates.
  hall("독산성과 세마대지", 127.019, 37.1828, true);
  hall("오산 궐리사", 127.062298, 37.159032, false);

  // Geumam-ri dolmens, represented at the municipal Dolmen Park point.
  {
    const { box, bead } = site("금암리 지석묘군", 127.04895, 37.17235, 121);
    bead(0, 14, 0, 219, 58, 157, 0x71b34b);
    for (const side of [-1, 1]) {
      box(side * 36, 52, 0, 36, 49, 59, 0x918682, 0, side * 0.14);
      bead(side * 73, 36, 35, 38, 26, 39, 0x398660);
      bead(side * 58, 41, 47, 24, 22, 24, 0xa3cf55);
    }
    box(0, 87, 0, 155, 36, 93, stone, -0.06, 0.08);
    bead(-39, 103, -7, 54, 12, 39, 0x839e56);
  }

  function batch(parts: Part[], geometry: THREE.BufferGeometry) {
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ roughness: 0.8 }), parts.length);
    const dummy = new THREE.Object3D();
    const color = new THREE.Color();
    parts.forEach(([x, y, z, w, h, d, paint, pitch, roll], i) => {
      dummy.position.set(x, y, z);
      dummy.rotation.set(pitch, 0, roll);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
      mesh.setColorAt(i, color.setHex(paint));
    });
    return mesh;
  }
  const meshes: THREE.Mesh[] = [
    batch(blocks, new RoundedBoxGeometry(1, 1, 1, 1, 0.23)),
    batch(beads, new THREE.SphereGeometry(0.5, 10, 7)),
  ];
  return { meshes, pins };
}
