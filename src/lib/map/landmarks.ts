import { sites } from "./sites";
import { publicModels } from "./public-models";
import { stadium } from "./stadium";
import { heritage } from "./heritage";
import { services } from "./services";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { FeatureCollection } from "geojson";
import { pointInRing, sampleTerrain, type TerrainGrid, type Projector } from "./project";

type Part = [number, number, number, number, number, number, number];
type Pin = { name: string; point: THREE.Vector3; kind: "civic" | "station" | "highway" | "avenue" };
const stations = [
  ["오산역", 127.06671, 37.14547],
  ["오산대역", 127.06306, 37.16944],
  ["세마역", 127.04333, 37.1875],
] as const;

// Symbolic scale, with each diorama anchored at its geographic position.
export function miniatureScene(
  land: FeatureCollection,
  roads: FeatureCollection,
  terrain: TerrainGrid,
  project: Projector,
) {
  const pins: Pin[] = [];
  const boxes: Part[] = [],
    beads: Part[] = [],
    trees: Part[] = [];
  const cream = 0xffedc6,
    navy = 0x153855,
    blue = 0x2267bc,
    red = 0xf55138,
    gold = 0xffad21;
  const ground = (lon: number, lat: number) => {
    const { x, z } = project.xz(lon, lat);
    return new THREE.Vector3(x, sampleTerrain(terrain, lon, lat) ?? 0, z);
  };
  for (const [name, lon, lat] of stations) {
    const p = ground(lon, lat);
    const add =
      (parts: Part[]) => (x: number, y: number, z: number, w: number, h: number, d: number, color: number) =>
        parts.push([p.x + x, p.y + y, p.z + z, w, h, d, color]);
    const box = add(boxes),
      bead = add(beads);
    // Porcelain platform, scalloped awning, station clock and a two-car commuter train.
    box(0, 10, 0, 208, 30, 158, navy);
    box(0, 28, 0, 200, 14, 152, cream);
    box(0, 61, -31, 148, 60, 66, gold);
    box(0, 93, -31, 181, 22, 89, blue);
    box(0, 105, -31, 163, 10, 76, 0x5cbedc);
    bead(0, 98, 11, 59, 59, 18, navy);
    bead(0, 98, 18, 46, 46, 10, cream);
    box(0, 104, 24, 5, 17, 4, navy);
    box(6, 98, 24, 14, 5, 4, navy);
    for (const side of [-1, 1]) {
      const x = side * 45;
      box(x, 60, -1, 32, 43, 9, navy);
      box(x, 59, 40, 88, 47, 54, cream);
      box(x, 79, 40, 84, 12, 50, red);
      box(x, 47, 40, 88, 14, 55, blue);
      for (const dx of [-25, 0, 25]) box(x + dx, 63, 66, 18, 17, 6, navy);
      box(side * 89, 63, 40, 5, 21, 37, navy);
      for (const dz of [26, 54]) bead(side * 90, 48, dz, 6, 9, 9, gold);
      for (const dx of [-24, 24]) bead(x + dx, 38, 61, 15, 15, 12, navy);
    }
    pins.push({ name, point: p.clone().add(new THREE.Vector3(0, 131, 0)), kind: "station" });
  }

  const civicBoxes: Part[] = [],
    civicBeads: Part[] = [];
  for (const {name,lon,lat} of sites.filter(site=>site.model==="city_hall")) {
    const paint = 0x149b91;
    const p = ground(lon, lat);
    const { x, y, z } = p;
    civicBoxes.push(
      [x, y + 12, z, 166, 26, 105, navy],
      [x, y + 50, z, 150, 70, 85, cream],
      [x, y + 86, z, 170, 19, 100, paint],
      [x, y + 96, z, 136, 15, 78, paint],
      [x, y + 125, z, 5, 52, 5, navy],
      [x + 19, y + 140, z, 40, 24, 6, red],
    );
    for (const dx of [-48, 0, 48]) {
      civicBoxes.push([x + dx, y + 47, z + 43, 34, 45, 9, navy], [x + dx, y + 45, z + 48, 25, 34, 5, paint]);
    }
    civicBeads.push([x, y + 93, z + 46, 39, 39, 14, gold], [x, y + 93, z + 51, 27, 27, 10, cream]);
    pins.push({ name, point: p.clone().add(new THREE.Vector3(0, 155, 0)), kind: "civic" });
  }
  const signs = new Map<string, THREE.Vector3[]>();
  for (const { properties, geometry } of roads.features) {
    const name = properties?.n;
    if (!name || geometry.type !== "LineString" || properties?.len < 150) continue;
    const highway = name.endsWith("고속도로");
    if (!highway && !["경기대로", "동부대로", "남부대로", "오산로", "북삼미로"].includes(name)) continue;
    const line = geometry.coordinates;
    const [lon, lat] = line[Math.floor(line.length / 2)];
    const p = ground(lon, lat);
    const prior = signs.get(name) ?? [];
    if (prior.some((q) => q.distanceTo(p) < (highway ? 1500 : 1950))) continue;
    prior.push(p);
    signs.set(name, prior);
    const { x, y, z } = p;
    const w = highway ? 104 : 72;
    for (const side of [-1, 1]) boxes.push([x + side * w * 0.35, y + 27, z, 7, 55, 7, navy]);
    boxes.push([x, y + 60, z, w, 45, 14, cream], [x, y + 60, z + 3, w - 6, 39, 15, highway ? 0x078865 : blue]);
    for (const dx of [-1, 1]) {
      boxes.push([x + dx * w * 0.2, y + 60, z + 11, 5, 20, 4, cream]);
      beads.push([x + dx * w * 0.2, y + 69, z + 12, 13, 9, 5, gold]);
    }
    pins.push({ name, point: p.clone().add(new THREE.Vector3(0, 84, 0)), kind: highway ? "highway" : "avenue" });
  }

  // Scatter small groves only within mapped green spaces, including their holes.
  let seed = 33;
  const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (const { properties, geometry } of land.features) {
    if (!/(park|wood|forest|village_green)$/.test(properties?.type)) continue;
    const polys =
      geometry.type === "Polygon"
        ? [geometry.coordinates]
        : geometry.type === "MultiPolygon"
          ? geometry.coordinates
          : [];
    for (const poly of polys) {
      const [ring, ...holes] = poly.map((r) => r.map(([lon, lat]) => project.xz(lon, lat)));
      const xs = ring.map((p) => p.x),
        zs = ring.map((p) => p.z);
      const left = Math.min(...xs),
        top = Math.min(...zs);
      const w = Math.max(...xs) - left,
        h = Math.max(...zs) - top;
      for (let i = 0; i < Math.min(70, 4 + (w * h) / 2600); i++) {
        const x = left + w * random(),
          z = top + h * random();
        if (!pointInRing(x, z, ring) || holes.some((hole) => pointInRing(x, z, hole))) continue;
        const [lon, lat] = project.lonLat(x, z);
        const y = sampleTerrain(terrain, lon, lat);
        if (y == null) continue;
        const r = 9 + random() * 13;
        trees.push(
          [x, y + 0.6 * r, z, r * 0.54, 2 * r, r * 0.54, 0x905435],
          [
            x,
            y + 1.6 * r,
            z,
            2 * r,
            2.5 * r,
            2 * r,
            [0x268768, 0x60af4a, 0x93c548, 0xffad33][Math.floor(random() * 3.2)],
          ],
        );
      }
    }
  }
  function batch(parts: Part[], geometry: THREE.BufferGeometry) {
    const mesh = new THREE.InstancedMesh(
      geometry,
      new THREE.MeshStandardMaterial({ roughness: 0.77 }),
      parts.length,
    );
    const matrix = new THREE.Matrix4(),
      color = new THREE.Color();
    parts.forEach(([x, y, z, w, h, d, c], i) => {
      mesh.setMatrixAt(i, matrix.makeScale(w, h, d).setPosition(x, y, z));
      mesh.setColorAt(i, color.setHex(c));
    });
    return mesh;
  }
  const props = [
    batch(boxes, new RoundedBoxGeometry(1, 1, 1, 1, 0.19)),
    batch(beads, new THREE.SphereGeometry(0.5, 10, 7)),
  ];
  const groves = batch(trees, new THREE.SphereGeometry(0.5, 7, 5));
  const civic = [
    batch(civicBoxes, new RoundedBoxGeometry(1, 1, 1, 1, 0.18)),
    batch(civicBeads, new THREE.SphereGeometry(0.5, 10, 7)),
  ];
  const sports = stadium(terrain, project);
  const culture = heritage(terrain, project);
  const publicSites = services(terrain, project);
  const additions = publicModels(terrain,project,sites);
  pins.unshift(...additions.pins,sports.pin, ...culture.pins, ...publicSites.pins);
  const models = [...additions.meshes, sports.mesh, ...culture.meshes, ...publicSites.meshes];
  return { pins, props, groves, civic, models, siteRecords: additions.siteRecords, syncSites: additions.syncSites };
}
