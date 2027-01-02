import { createGroves } from "./groves";
import { sites } from "./sites";
import { publicModels } from "./public-models";
import { stadium } from "./stadium";
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import type { FeatureCollection } from "geojson";
import type { MarkerRecord } from "./meshes";
import { pointInRing, sampleTerrain, type TerrainGrid, type Projector } from "./project";

type Part = [number, number, number, number, number, number, number];
type Pin = { name: string; point: THREE.Vector3; kind: "civic" | "station" | "highway" | "avenue" };

// Preserve each model's ground clearance without changing its geographic anchor.
export function drapeFacilities(records: MarkerRecord[], terrain: TerrainGrid, project: Projector) {
  for (const { x, y, z, props } of records) {
    const dx = Number(props.drawX ?? x), dz = Number(props.drawZ ?? z);
    if (dx === x && dz === z) {
      if (props.drawY != null) props.drawY = y;
      continue;
    }
    const before = sampleTerrain(terrain, ...project.lonLat(x, z));
    const after = sampleTerrain(terrain, ...project.lonLat(dx, dz));
    props.drawY = before == null || after == null ? y : y + (after - before);
  }
}
// Symbolic scale, with each diorama anchored at its geographic position.
export function miniatureScene(
  land: FeatureCollection,
  roads: FeatureCollection,
  terrain: TerrainGrid,
  project: Projector,
  mobile = false,
) {
  const pins: Pin[] = [];
  const boxes: Part[] = [],
    beads: Part[] = [],
    trees: {x:number;y:number;z:number;radius:number;paint:number}[] = [];
  const cream = 0xffedc6,
    navy = 0x153855, blue = 0x2267bc,
    gold = 0xffad21;
  const sports = stadium(terrain,project);
  const additions = publicModels(terrain,project,sites,mobile);
  const reserves = [...additions.siteRecords,sports.record];
  const ground = (lon: number, lat: number) => {
    const { x, z } = project.xz(lon, lat);
    return new THREE.Vector3(x, sampleTerrain(terrain, lon, lat) ?? 0, z);
  };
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
    const w = highway ? 34 : 23;
    for (const side of [-1, 1]) boxes.push([x + side * w * 0.35, y + 9, z, 2.4, 18, 2.4, navy]);
    boxes.push([x, y + 20, z, w, 15, 4, cream], [x, y + 20, z + 1, w - 2, 13, 4.5, highway ? 0x078865 : blue]);
    for (const dx of [-1, 1]) {
      boxes.push([x + dx * w * 0.2, y + 20, z + 4, 2, 7, 1.6, cream]);
      beads.push([x + dx * w * 0.2, y + 23, z + 4, 4.3, 3, 2, gold]);
    }
    pins.push({ name, point: p.clone().add(new THREE.Vector3(0, 31, 0)), kind: highway ? "highway" : "avenue" });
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
        const paint = [0x268768, 0x60af4a, 0x93c548, 0xffad33][Math.floor(random() * 3.2)];
        if (reserves.some(({x:cx,z:cz,props}) => Math.abs(x-cx)<Number(props.radius)+7 &&
          Math.abs(z-cz)<Number(props.halfDepth)+7)) continue;
        trees.push({x, y, z, radius:r, paint});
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
  const groves = createGroves(trees,mobile);
  pins.unshift(...additions.pins,sports.pin);
  const models = [...additions.meshes, sports.mesh];
  return {
    pins, props, groves: groves.meshes, models, libraryMesh: additions.libraryMesh,
    syncSiteView: additions.syncSiteView, siteRoof: additions.siteRoof, martBounds: additions.martBounds,
    reserveGroves: groves.reserve, syncGroves: groves.update,
    siteRecords: [...additions.siteRecords, sports.record],
    syncSites(now: Date) { additions.syncSites(now); sports.sync(); },
  };
}
