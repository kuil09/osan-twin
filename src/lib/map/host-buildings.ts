import type * as THREE from "three";
import type { MarkerRecord } from "./meshes";

type Building = {
  start: number;
  end: number;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  saved?: Float32Array;
};

// Test the actual projected roof and bevel triangles. A bounding rectangle
// alone would also hide buildings for markers in courtyards and L-shaped gaps.
function contains(b: Building, positions: Float32Array, x: number, z: number) {
  if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) return false;
  const p = b.saved ?? positions;
  const end = b.saved ? p.length : b.end;
  for (let i = b.saved ? 0 : b.start; i < end; i += 9) {
    const ax = p[i], az = p[i + 2];
    const bx = p[i + 3] - ax, bz = p[i + 5] - az;
    const cx = p[i + 6] - ax, cz = p[i + 8] - az;
    const det = bx * cz - cx * bz;
    if (det === 0) continue;
    const u = ((x - ax) * cz - (z - az) * cx) / det;
    const v = (bx * (z - az) - bz * (x - ax)) / det;
    if (u >= 0 && v >= 0 && u + v <= 1) return true;
  }
  return false;
}

// buildBuildings emits consecutive, unindexed triangles per pick id.
// Collapsing a hidden building's triangles preserves faceIndex and the
// original bounds for raycasting. Only hidden spans need a backup.
export function hostBuildingMask(geometry: THREE.BufferGeometry, pick: Uint32Array) {
  const attr = geometry.getAttribute("position");
  if (geometry.index || !attr || "isInterleavedBufferAttribute" in attr ||
      attr.itemSize !== 3 || attr.count !== pick.length * 3 || !(attr.array instanceof Float32Array)) {
    throw new Error("Expected buildBuildings triangle positions and matching pick ids");
  }
  const positions = attr.array;
  const cell = 64;
  const grid = new Map<number, Building[]>();
  const key = (x: number, z: number) => x * 65536 + z;
  for (let face = 0; face < pick.length;) {
    const start = face * 9, id = pick[face];
    do { face++; } while (face < pick.length && pick[face] === id);
    const end = face * 9;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (let i = start; i < end; i += 3) {
      const x = positions[i], z = positions[i + 2];
      minX = Math.min(minX, x);
      maxX = Math.max(maxX, x);
      minZ = Math.min(minZ, z);
      maxZ = Math.max(maxZ, z);
    }
    const building = { start, end, minX, maxX, minZ, maxZ };
    for (let x = Math.floor(minX / cell); x <= Math.floor(maxX / cell); x++) {
      for (let z = Math.floor(minZ / cell); z <= Math.floor(maxZ / cell); z++) {
        const k = key(x, z);
        const bucket = grid.get(k);
        if (bucket) bucket.push(building);
        else grid.set(k, [building]);
      }
    }
  }

  let hidden = new Set<Building>();
  return (facilities: MarkerRecord[]) => {
    const next = new Set<Building>();
    // Use the geographic point, never a collision-adjusted neighbour's lot.
    for (const { x, z, props } of facilities) {
      if (props.kind === "bus" || props.kind === "stop" || props.kind === "stops") continue;
      const bucket = grid.get(key(Math.floor(x / cell), Math.floor(z / cell)));
      if (!bucket) continue;
      for (const b of bucket) {
        if (!contains(b, positions, x, z)) continue;
        next.add(b);
        break;
      }
    }
    let changed = false;
    for (const b of hidden) {
      if (next.has(b) || !b.saved) continue;
      positions.set(b.saved, b.start);
      b.saved = undefined;
      attr.addUpdateRange(b.start, b.end - b.start);
      changed = true;
    }
    for (const b of next) {
      if (b.saved) continue;
      b.saved = positions.slice(b.start, b.end);
      for (let i = b.start + 3; i < b.end; i += 3) {
        positions[i] = positions[b.start];
        positions[i + 1] = positions[b.start + 1];
        positions[i + 2] = positions[b.start + 2];
      }
      attr.addUpdateRange(b.start, b.end - b.start);
      changed = true;
    }
    if (changed) attr.needsUpdate = true;
    hidden = next;
  };
}
