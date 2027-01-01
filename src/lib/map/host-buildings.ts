import { storeCutaway } from "./store-cutaway";
import * as THREE from "three";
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
function inBounds(b: Building, x: number, z: number) {
  return x >= b.minX && x <= b.maxX && z >= b.minZ && z <= b.maxZ;
}

function roofHeight(
  p: Float32Array, start: number, end: number, x: number, z: number, firstOnly = false,
) {
  let top = -Infinity;
  for (let i = start; i < end; i += 9) {
    const ax = p[i], az = p[i + 2];
    const bx = p[i + 3] - ax, bz = p[i + 5] - az;
    const cx = p[i + 6] - ax, cz = p[i + 8] - az;
    const det = bx * cz - cx * bz;
    if (det === 0) continue;
    const u = ((x - ax) * cz - (z - az) * cx) / det;
    const v = (bx * (z - az) - bz * (x - ax)) / det;
    if (u < 0 || v < 0 || u + v > 1) continue;
    // A canopy may have a lower face, and a tower a separate lift room.
    // Interpolate the visible surface at this point, including bevels.
    const y = p[i+1] + (p[i+4] - p[i+1]) * u + (p[i+7] - p[i+1]) * v;
    if (firstOnly) return y;
    top = Math.max(top, y);
  }
  return top;
}

function contains(b: Building, positions: Float32Array, x: number, z: number) {
  if (!inBounds(b, x, z)) return false;
  const p = b.saved ?? positions;
  return roofHeight(p, b.saved ? 0 : b.start, b.saved ? p.length : b.end, x, z, true) > -Infinity;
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
  const cutaway = storeCutaway<Building>(geometry, pick);
  const mask = (facilities: MarkerRecord[]) => {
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
    // Unlike a host, an adjoining building is not replaced. Only trim its
    // actual intersection with the final, scaled shop footprint.
    const candidates = new Map<Building, THREE.Box3[]>();
    for (const { x, y, z, props: p } of facilities) {
      if (p.kind !== "grocery" && p.kind !== "mart" && p.kind !== "daiso") continue;
      const scale = Number(p.layoutScale ?? 1);
      const cx = Number(p.drawX ?? x), cy = Number(p.drawY ?? y), cz = Number(p.drawZ ?? z);
      // 2 mm covers float32 transforms of the two independent batches.
      const w = Number(p.radius)*scale + .002, d = Number(p.halfDepth)*scale + .002;
      if (![cx,cy,cz,w,d,p.modelBottom,p.modelTop].every(Number.isFinite)) continue;
      const box = new THREE.Box3(
        new THREE.Vector3(cx-w,cy+Number(p.modelBottom)*scale,cz-d),
        new THREE.Vector3(cx+w,cy+Number(p.modelTop)*scale,cz+d),
      );
      for (let i = Math.floor((cx-w)/cell); i <= Math.floor((cx+w)/cell); i++) {
        for (let j = Math.floor((cz-d)/cell); j <= Math.floor((cz+d)/cell); j++) {
          for (const b of grid.get(key(i,j)) ?? []) {
            if (next.has(b) || b.minX >= cx+w || b.maxX <= cx-w || b.minZ >= cz+d || b.maxZ <= cz-d) continue;
            const boxes = candidates.get(b);
            if (!boxes) candidates.set(b,[box]);
            else if (boxes.at(-1) !== box) boxes.push(box);
          }
        }
      }
    }
    for (const span of cutaway.update(candidates)) next.add(span);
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
  // Shelters are not tenants. Test the original roof projection (including
  // a currently masked building) so nearby stops never delete a building.
  const coversPoint = (x:number,z:number) => {
    const bucket = grid.get(key(Math.floor(x / cell),Math.floor(z / cell)));
    return bucket?.some(b=>contains(b,positions,x,z)) ?? false;
  };
  // Queries for indoor services must follow the current rendering, unlike
  // coversPoint. A displaced host or a shop's cut-out leaves no roof there.
  const roofAt = (x: number, z: number): number | undefined => {
    const bucket = grid.get(key(Math.floor(x / cell), Math.floor(z / cell)));
    if (!bucket) return;
    let top = -Infinity, checkRemainder = false;
    for (const b of bucket) {
      if (!inBounds(b, x, z)) continue;
      if (b.saved) {
        checkRemainder = true;
        continue;
      }
      top = Math.max(top, roofHeight(positions, b.start, b.end, x, z));
    }
    if (checkRemainder && cutaway.mesh.visible) {
      const parts = cutaway.mesh.geometry.getAttribute("position").array;
      if (parts instanceof Float32Array) top = Math.max(top, roofHeight(parts, 0, parts.length, x, z));
    }
    return Number.isFinite(top) ? top : undefined;
  };
  return Object.assign(mask,{remainder: cutaway.mesh,coversPoint,roofAt});
}
