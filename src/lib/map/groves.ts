import * as THREE from "three";
import { clay } from "claymation/kit";
import { facilityClearance } from "./facility-layout";
import type { MarkerRecord } from "./meshes";

type TreePoint = { x: number; y: number; z: number; radius: number; paint: number };
type Species = "pine" | "maple" | "broadleaf";

// One indexed mould per species. The first triangles are the complete distant
// silhouette. The rest can be skipped without swapping buffers or materials.
function mould(species: Species, mobile: boolean) {
  const vertices: number[] = [], colors: number[] = [], triangles: number[] = [];
  const pine = species === "pine", maple = species === "maple";
  const sides = mobile ? 7 : 9;
  const bark = 0x955d40;
  const shade = pine ? 0x286d57 : maple ? 0xce5939 : 0x51974d;
  const mid = pine ? 0x318768 : maple ? 0xf18b36 : 0x81ba51;
  const light = pine ? 0x53a677 : maple ? 0xffb543 : 0xa2cf59;
  const tip = pine ? 0x8ac982 : maple ? 0xffda70 : 0xd0e77b;

  // Join horizontal rings, sharing seam vertices for a smooth rounded edge.
  // Each ring gives its height, horizontal radius and lateral drift.
  function press(
    x: number, y: number, z: number, color: number, count: number,
    profile: [number, number, number][], depth = 1, yaw = 0, wobble = 0,
  ) {
    const tint = new THREE.Color(color);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    let previous = 0;
    profile.forEach(([height, radius, drift], row) => {
      const start = vertices.length / 3;
      const value = 0.64 + 0.4 * row / (profile.length - 1);
      for (let i = 0; i < (radius ? count : 1); i++) {
        const angle = 2 * Math.PI * i / count;
        const r = radius * (1 + wobble * Math.sin(3 * angle + 0.7 * row));
        const dx = drift + r * Math.cos(angle), dz = depth * r * Math.sin(angle);
        vertices.push(x + c * dx - s * dz, y + height + wobble * r * Math.sin(2 * angle), z + s * dx + c * dz);
        colors.push(tint.r * value, tint.g * value, tint.b * value);
      }
      if (row > 0) {
        const bottom = profile[row - 1][1] === 0;
        for (let i = 0; i < count; i++) {
          const next = (i + 1) % count;
          if (!bottom) triangles.push(previous + i, start + (radius ? i : 0), previous + next);
          if (radius) triangles.push(start + i, start + next, previous + (bottom ? 0 : next));
        }
      }
      previous = start;
    });
  }

  function lobe(x: number, y: number, z: number, r: number, h: number, color: number, yaw: number, fine = false) {
    press(x, y, z, color, fine ? 5 : sides, [
      [-h, 0, 0], [-0.45*h, 0.92*r, 0], [0.4*h, 0.86*r, 0.1*r], [h, 0, 0.22*r],
    ], fine ? 0.52 : 0.86, yaw, 0.065);
  }

  press(0, 0, 0, bark, 6, [[-0.35, 0.54, 0], [1, 0.37, 0.04], [6, 0.22, -0.19]]);
  if (pine) {
    press(0, 0, 0, mid, sides, [
      [2.5, 0, 0], [3.15, 2.68, 0], [4.3, 2.42, 0], [8.9, 0.91, -0.19], [10, 0, -0.36],
    ], 0.96, 0, 0.065);
  } else {
    const width = maple ? 3.95 : 3.38;
    press(0, 0, 0, mid, sides, [
      [3.1, 0, 0], [4.8, width * 0.87, 0], [6.8, width, 0.12],
      [9.1, width * 0.63, -0.24], [10, 0, -0.54],
    ], 0.91, 0, 0.08);
  }
  const silhouette = triangles.length;

  if (pine) {
    // Overlapping skirts with soft, slightly off-centre tips.
    for (const [y, r, h, color] of [[4.4, 2.46, 3.96, mid], [6.4, 1.86, 3.6, light]]) {
      press(0, y, 0, color, sides, [
        [0, 0, 0], [0.56, r, 0], [1.32, r * 0.87, -0.13], [h - 0.42, 0.56, -0.26], [h, 0, -0.36],
      ], 0.95, y, 0.08);
    }
  } else {
    for (const yaw of [0.21, 3.45]) {
      press(0, 2.1, 0, bark, 5, [[0, 0.25, 0], [1.8, 0.19, 1.46], [3.4, 0.12, 2.23]], 1, yaw);
    }
    const reach = maple ? 2.58 : 2.14;
    lobe(reach, 5.74, 0.4, 1.95, 1.76, shade, 0.38);
    lobe(-reach, 6.44, -0.52, 1.86, 1.97, light, 2.94);
    lobe(0.52, 7.62, 1.74, 1.82, 1.79, light, 1.44);
    lobe(-0.28, 7.15, -1.92, 1.92, 1.7, shade, -1.55);
  }
  const crown = triangles.length;

  // Pinched pairs on the sun-facing rim. Only visible on close inspection.
  if (pine) {
    lobe(1.43, 7.72, 0.32, 0.43, 0.67, tip, 0.57, true);
    lobe(-1.29, 5.84, -1.74, 0.5, 0.62, light, 1.2, true);
  } else {
    lobe(-0.93, 9.72, 0.55, 0.81, 0.4, light, 2.82, true);
    lobe(-0.24, 9.86, 0.91, 0.64, 0.32, tip, 1.12, true);
    if (!mobile) {
      lobe(2.31, 8.56, -0.47, 0.77, 0.44, light, 1.4, true);
      lobe(2.56, 8.21, 0.38, 0.62, 0.36, tip, -0.23, true);
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(vertices, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(triangles);
  geometry.computeVertexNormals();
  geometry.computeBoundingBox();
  geometry.computeBoundingSphere();
  return { geometry, silhouette, crown, full: triangles.length };
}

export function createGroves(points: readonly TreePoint[], mobile: boolean) {
  const batches: Record<Species, TreePoint[]> = { pine: [], maple: [], broadleaf: [] };
  for (const point of points) {
    const kind = point.paint === 0x268768 ? "pine" : point.paint === 0xffad33 ? "maple" : "broadleaf";
    batches[kind].push(point);
  }
  const matrix = new THREE.Matrix4(), scale = new THREE.Vector3(), tint = new THREE.Color();
  // Keep the source matrices immutable. Compact only the visible subset
  // into the GPU buffers, preserving the original species and tint order.
  const cells = new Map<number, THREE.Box3[]>();
  const blocked = new Set<THREE.Box3>();
  const cell = 96;
  function visitCells(x0:number,z0:number,x1:number,z1:number,visit:(key:number)=>void) {
    for(let i=Math.floor(x0/cell);i<=Math.floor(x1/cell);i++)
      for(let j=Math.floor(z0/cell);j<=Math.floor(z1/cell);j++) visit(i*65536+j);
  }
  const frustum = new THREE.Frustum();
  const projection = new THREE.Matrix4(), previous = new THREE.Matrix4();
  let dirty = true;
  const batchesInView: Array<(pixels:number)=>void> = [];
  const meshes: THREE.InstancedMesh<THREE.BufferGeometry, THREE.MeshPhysicalMaterial>[] = [];
  for (const kind of Object.keys(batches) as Species[]) {
    const batch = batches[kind];
    if (!batch.length) continue;
    const { geometry, silhouette, crown, full } = mould(kind, mobile);
    const material = clay(0xffffff, {
      vertexColors: true, detail: 0.44, prints: mobile ? 0 : 0.17,
      scale: 1.5, boil: 0, shine: 0.2, wax: 0.84,
    });
    const mesh = new THREE.InstancedMesh(geometry, material, batch.length);
    mesh.name = "grove-" + kind;
    const top = geometry.boundingBox!.max.y;
    batch.forEach(({ x, y, z, radius, paint }, i) => {
      // Stable across filtering, chunk changes and revisits to the map.
      const seed = Math.sin(x * 1.37 + z * 5.79) * 43758.5453;
      const t = seed - Math.floor(seed);
      const height = THREE.MathUtils.clamp(6 + (radius - 9) * 10 / 13, 6, 16);
      const width = height * (0.086 + 0.018 * t);
      matrix.makeRotationY(2 * Math.PI * t).scale(scale.set(width, height / top, height * (0.104 - 0.018 * t)));
      mesh.setMatrixAt(i, matrix.setPosition(x, y, z));
      tint.setHex(paint === 0x60af4a ? 0xb1f5cb : paint === 0x93c548 ? 0xfff5af : 0xffffff);
      mesh.setColorAt(i, tint.multiplyScalar(0.89 + 0.11 * t));
    });
    const boxes = batch.map((_,i)=>{
      mesh.getMatrixAt(i,matrix);
      const box = geometry.boundingBox!.clone().applyMatrix4(matrix);
      visitCells(box.min.x,box.min.z,box.max.x,box.max.z,key=>{
        const bucket = cells.get(key) ?? [];
        bucket.push(box);
        cells.set(key,bucket);
      });
      return box;
    });
    const matrixData = mesh.instanceMatrix;
    const tintData = mesh.instanceColor!;
    const transforms = matrixData.array.slice();
    const tints = tintData.array.slice();
    const ids = Uint32Array.from(batch,(_,i)=>i);
    matrixData.setUsage(THREE.DynamicDrawUsage);
    tintData.setUsage(THREE.DynamicDrawUsage);
    // Three caches a single bounding sphere for the first visible subset.
    // Per-tree frustum checks below supersede that stale aggregate bound.
    mesh.frustumCulled = false;
    batchesInView.push(pixels=>{
      geometry.setDrawRange(0, pixels < 7 ? silhouette : pixels < 23 ? crown : full);
      let count = 0, start = batch.length;
      for (let i=0;i<boxes.length;i++) {
        if (!frustum.intersectsBox(boxes[i]) || blocked.has(boxes[i])) continue;
        if (ids[count] !== i) {
          ids[count] = i;
          start = Math.min(start,count);
          for(let j=0;j<16;j++) matrixData.array[16*count+j] = transforms[16*i+j];
          for(let j=0;j<3;j++) tintData.array[3*count+j] = tints[3*i+j];
        }
        count++;
      }
      mesh.count = count;
      mesh.visible = count > 0;
      if (start >= count) return;
      for(const data of [matrixData,tintData]) {
        data.clearUpdateRanges();
        data.addUpdateRange(start*data.itemSize,(count-start)*data.itemSize);
        data.needsUpdate = true;
      }
    });
    meshes.push(mesh);
  }

  function reserve(records: readonly MarkerRecord[]) {
    blocked.clear();
    dirty = true;
    for (const record of records) {
      const {props} = record;
      const x = Number(props.drawX ?? record.x), z = Number(props.drawZ ?? record.z);
      const scale = Number(props.layoutScale ?? 1);
      const {width,depth} = facilityClearance(record);
      const left = x-width*scale, right = x+width*scale, near = z-depth*scale, far = z+depth*scale;
      visitCells(left,near,right,far,key=>{
        const bucket = cells.get(key);
        if (!bucket) return;
        for (const box of bucket) {
          if (box.max.x >= left && box.min.x <= right && box.max.z >= near && box.min.z <= far) blocked.add(box);
        }
      });
    }
  }

  // Must run before WebGLRenderer uploads instance attributes. onBeforeRender
  // is too late for a one-frame pan or a final frame following a layer toggle.
  let lastHeight = 0, lastRadius = 0;
  function update(camera: THREE.Camera, height:number, radius:number) {
    projection.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    if (!dirty && lastHeight === height && lastRadius === radius && projection.equals(previous)) return;
    previous.copy(projection);
    lastHeight = height;
    lastRadius = radius;
    dirty = false;
    frustum.setFromProjectionMatrix(projection);
    const pixels = 5.5 * height * camera.projectionMatrix.elements[5] / Math.max(1,radius);
    for (const sync of batchesInView) sync(pixels);
  }
  return {meshes,reserve,update};
}
