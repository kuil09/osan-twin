import { campsite } from "./sites";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { sampleTerrain, type TerrainGrid, type Projector } from "./project";

type Part = [number, number, number, number, number, number, number, number, string];
type Pin = { name: string; point: THREE.Vector3; kind: "civic" };

// Site anchors, not building footprints. Fire HQ moved from the old charger
// location on Cheonghak-ro to 문헌공로 30 (https://119.gg.go.kr/osan).
// Address point https://findby.co.kr/details/18110-413703198048-st-652c0f64f27008be2c5f2945
const sites = [
  ["오산소방서", 127.053823, 37.1753074],
  ["오산경찰서", 127.082252, 37.153602], // events.json, OSM civic_police
  [campsite.name, campsite.lon, campsite.lat],
] as const;

export function services(terrain: TerrainGrid, project: Projector) {
  const pins: Pin[] = [];
  const boxes: Part[] = [], beads: Part[] = [], cones: Part[] = [];
  const navy = 0x183351, blue = 0x2377cc, glass = 0x69cbea, cream = 0xffefd2;
  const red = 0xe73a2a, gold = 0xffb822, pine = 0x17846a, mint = 0x6fbe63;
  for (const [name, lon, lat] of sites) {
    const { x, z } = project.xz(lon, lat);
    const y = sampleTerrain(terrain, lon, lat);
    if (y == null) continue;
    const add = (parts: Part[]) =>
      (dx: number, dy: number, dz: number, w: number, h: number, d: number, paint: number, tilt = 0) =>
        parts.push([x + dx, y + dy, z + dz, w, h, d, paint, tilt, name === campsite.name ? campsite.id : ""]);
    const box = add(boxes), bead = add(beads), cone = add(cones);
    const camp = name === campsite.name;
    const fire = name === "오산소방서";
    pins.push({ name, point: new THREE.Vector3(x, y + (camp ? 123 : 156), z), kind: "civic" });

    if (camp) {
      bead(0, 10, 0, 243, 44, 190, pine);
      bead(0, 19, 0, 233, 33, 184, mint);
      // Canvas tents with rolled seams, dark triangular doors and pennants.
      for (const side of [-1, 1]) {
        const tx = side * 49, tz = side * 15;
        cone(tx, 60, tz, 94, 66, 94, side < 0 ? gold : 0xff7743);
        cone(tx, 49, tz + 24, 43, 42, 43, navy);
        for (const edge of [-1, 1]) {
          box(tx + edge * 13, 60, tz + 22, 4, 70, 4, cream, edge * 0.4);
        }
        box(tx, 96, tz, 4, 32, 4, 0x925634);
        box(tx + 10, 106, tz, 22, 12, 5, side < 0 ? red : blue);
      }
      for (const [dx, dz, h] of [[-84, 18, 48], [-8, -54, 66], [64, -42, 73], [92, -19, 52]]) {
        box(dx, 43, dz, 10, 37, 10, 0x965838);
        cone(dx, 47 + h * .24, dz, 46, h, 46, pine);
        cone(dx, 47 + h * .48, dz, 36, h * .85, 36, 0x269965);
      }
      for (const s of [-1, 1]) box(s * 6, 36, 53, 38, 10, 12, 0x985033, s * .33);
      bead(0, 51, 53, 25, 38, 22, red, -.2);
      bead(0, 48, 61, 15, 21, 13, gold);
      continue;
    }

    const paint = fire ? red : blue;
    box(0, 12, 0, 215, 30, 164, navy);
    box(0, 29, 0, 208, 14, 158, 0xb0becb);
    if (fire) {
      // Engine bays, striped shutters and a lookout tower.
      box(-22, 70, -31, 139, 77, 76, red);
      box(-22, 110, -31, 151, 13, 90, cream);
      for (const dx of [-54, 10]) {
        box(dx, 64, 9, 52, 58, 7, navy);
        for (const dy of [56, 66, 76, 86]) box(dx, dy, 14, 43, 7, 5, 0x96b1c5);
        box(dx, 100, 10, 41, 8, 6, gold);
      }
      box(68, 81, -30, 45, 102, 68, cream);
      box(68, 113, -30, 47, 21, 71, navy);
      box(68, 134, -30, 59, 16, 79, red);
      bead(68, 148, -30, 17, 20, 17, gold);
      for (const dy of [58, 72, 86]) box(68, dy, 6, 26, 7, 5, red);
    } else {
      // Blue precinct, glazed lobby and a gold winged badge.
      box(0, 72, -30, 177, 82, 71, cream);
      box(0, 114, -30, 192, 16, 86, blue);
      box(0, 72, 6, 52, 83, 23, navy);
      for (const side of [-1, 1]) {
        box(side * 10, 58, 19, 16, 42, 5, glass);
        for (const dx of [41, 67]) {
          for (const dy of [59, 89]) box(side * dx, dy, 7, 20, 20, 7, navy);
        }
        box(side * 23, 119, 13, 41, 13, 10, gold, side * .34);
      }
      bead(0, 119, 14, 37, 40, 15, gold);
      bead(0, 119, 22, 19, 21, 6, navy);
    }

    // Side-on rescue ladder truck or two-tone patrol car.
    const width = fire ? 138 : 112;
    box(0, 58, 49, width, 28, 47, fire ? red : cream);
    box(0, 56, 73, width - 6, 9, 5, fire ? cream : blue);
    box(width / 2, 51, 49, 8, 10, 48, navy);
    box(width / 2, 64, 49, 6, 9, 33, gold);
    if (fire) {
      box(43, 78, 49, 44, 34, 43, red);
      box(43, 81, 71, 32, 18, 5, navy);
      box(65, 81, 49, 5, 18, 35, glass);
      for (const dz of [36, 60]) box(-24, 81, dz, 102, 8, 7, cream);
      for (let dx = -66; dx <= 18; dx += 14) box(dx, 81, 48, 5, 5, 27, cream);
      bead(42, 98, 49, 17, 15, 19, gold);
    } else {
      box(-3, 76, 49, 68, 28, 43, navy);
      box(-3, 90, 49, 58, 7, 40, cream);
      box(-3, 79, 70, 6, 19, 4, cream);
      box(-14, 98, 49, 22, 11, 17, red);
      box(8, 98, 49, 22, 11, 17, blue);
      bead(-4, 57, 77, 15, 16, 5, gold);
    }
    for (const dx of fire ? [-49, -18, 44] : [-35, 35]) {
      bead(dx, 46, 70, 30, 30, 17, navy);
      bead(dx, 46, 78, 14, 14, 5, cream);
    }
  }

  function batch(parts: Part[], geometry: THREE.BufferGeometry) {
    const mesh = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ roughness: .79 }), parts.length);
    mesh.userData.siteIds = parts.map(part=>part[8]);
    const matrix = new THREE.Matrix4(), size = new THREE.Vector3(), color = new THREE.Color();
    parts.forEach(([x, y, z, w, h, d, paint, angle], i) => {
      mesh.setMatrixAt(i, matrix.makeRotationZ(angle).scale(size.set(w, h, d)).setPosition(x, y, z));
      mesh.setColorAt(i, color.setHex(paint));
    });
    return mesh;
  }
  return {
    pins,
    meshes: [
      batch(boxes, new RoundedBoxGeometry(1, 1, 1, 1, .18)),
      batch(beads, new THREE.SphereGeometry(.5, 12, 8)),
      batch(cones, new THREE.ConeGeometry(.5, 1, 12)),
    ],
  };
}
