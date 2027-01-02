import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import { clay } from "claymation/kit";
import { makeTerrainSurface, type Projector, type TerrainGrid } from "./project";

export type LocalPoint = {
  id: string;
  service: string;
  lat: number;
  lon: number;
  roadAngle?: number;
};

type Stamp = "yellow" | "grit" | "ice" | "ring" | "selected";
type Placement = { point: LocalPoint; matrix: THREE.Matrix4 };
type Surface = (x: number, z: number, y: number) => number;
type RoofAt = (x: number, z: number) => number | undefined;

const indoor = new Set(["kiosk", "shelter", "charger", "care", "inspection"]);

const cream = 0xfff5ce;
const ink = 0x164754;
const teal = 0x068b88;

// Bake the rounded parts into a single indexed mould. A tap on a stud, latch
// or snowflake returns the same instance as the rest of that location.
function mould(kind: Stamp, curbDepth: number) {
  const positions: number[] = [], normals: number[] = [], colors: number[] = [], faces: number[] = [];
  function add(shape: THREE.BufferGeometry, color: number, x = 0, y = 0, z = 0) {
    const tint = new THREE.Color(color);
    const { position, normal } = shape.attributes;
    const base = positions.length / 3;
    for (let i = 0; i < position.count; i++) {
      positions.push(position.getX(i) + x, position.getY(i) + y, position.getZ(i) + z);
      normals.push(normal.getX(i), normal.getY(i), normal.getZ(i));
      colors.push(tint.r, tint.g, tint.b);
    }
    const length = shape.index?.count ?? position.count;
    for (let i = 0; i < length; i++) faces.push(base + (shape.index?.getX(i) ?? i));
    shape.dispose();
  }

  function box(color: number, x: number, y: number, z: number, w: number, h: number, d: number, r: number) {
    add(new RoundedBoxGeometry(w, h, d, 1, r), color, x, y, z);
  }
  function rim(radius: number, tube: number, color: number) {
    const ring = new THREE.TorusGeometry(radius, tube, 6, 32);
    add(ring.rotateX(-Math.PI / 2).scale(1, .52, 1), color, 0, tube * .52);
  }

  if (kind === "yellow") {
    // A waiting mat with two shoe prints. Neither a direction arrow nor a
    // painted crossing. The plinth meets the ground at raised street edges.
    if (curbDepth > 0) box(0xe4cd9c, 0, -curbDepth/2, 0, 5.48, curbDepth+.06, 3.26, .12);
    box(0x72491e, 0, .09, 0, 5.60, .18, 3.35, .09);
    box(0xffcd0d, 0, .18, 0, 5.38, .2, 3.13, .10);
    for (const side of [-1, 1]) {
      const sole = new THREE.SphereGeometry(1, 10, 6);
      add(sole.scale(.43, .09, .68).rotateY(side * -.16), ink, side * .74, .28, -.42);
      const heel = new THREE.SphereGeometry(1, 10, 5);
      add(heel.scale(.35, .080, .31), ink, side * .6, .28, .69);
      for (const z of [-.84, -.42, 0, .42, .84]) {
        add(new THREE.SphereGeometry(1, 8, 4).scale(.18, .120, .18), 0xfff2aa, side * 1.85, .28, z);
      }
    }
  } else if (kind === "grit") {
    // Small rounded street bin with a rolled lid, inset, hinges and brass clasp.
    box(0x984328, 0, .16, 0, 3.45, .32, 2.06, .15);
    box(0xed6927, 0, 1.03, 0, 3.78, 1.88, 2.4, .32);
    box(0xff9345, 0, 1.03, 1.14, 2.95, 1.12, .22, .1);
    box(ink, 0, 1.96, 0, 4.07, .36, 2.67, .17);
    box(teal, 0, 2.19, 0, 4.15, .48, 2.74, .23);
    box(0x51bcb0, 0, 2.41, 0, 3.27, .18, 1.99, .09);
    for (const x of [-1.18, 1.18]) {
      box(ink, x, 2.12, -1.35, .55, .4, .32, .15);
      box(cream, x, 1.09, 1.25, .28, .5, .12, .06);
    }
    box(ink, 0, 1.92, 1.36, .72, .58, .21, .1);
    box(0xffce51, 0, 1.89, 1.48, .43, .34, .14, .07);
  } else if (kind === "ice") {
    add(new THREE.CylinderGeometry(2.8, 2.94, .18, 24), 0x226898, 0, .09);
    rim(2.85, .19, 0x8adeff);
    // Six short arms pressed into one disk. No connection between endpoints.
    for (let i = 0; i < 6; i++) {
      const angle = i * Math.PI / 3;
      const arm = new THREE.BoxGeometry(.36, .14, 2.27);
      add(arm.translate(0, .245, 1.1).rotateY(angle), 0xe6fbff);
      for (const sign of [-1, 1]) {
        const twig = new THREE.BoxGeometry(.28, .12, .99);
        add(twig.rotateY(sign * .86).translate(sign * .36, .235, 1.57).rotateY(angle), 0xb5eeff);
      }
    }
    add(new THREE.CylinderGeometry(.49, .54, .22, 6), 0xffffff, 0, .23);
  } else if (kind === "selected") {
    // The active rim leaves the underlying model and the map visible.
    rim(3.95, .34, ink);
    rim(4.52, .34, cream);
  } else {
    // A pale edge and a dark teal centre read on brick as well as grey roofs.
    rim(2.42, .57, teal);
    rim(3.12, .29, cream);
    add(new THREE.CylinderGeometry(.94, 1.12, .26, 16), cream, 0, .13);
    add(new THREE.SphereGeometry(1, 16, 6).scale(.88, .44, .88), ink, 0, .26);
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setIndex(faces);
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  return geometry;
}

// Estimate a tangent at the actual location. A deck edge or kerb is not a ramp:
// ignore a probe with an abrupt height change instead of tipping the whole symbol.
function placement(
  point: LocalPoint, terrain: TerrainGrid, projector: Projector, floor: ReturnType<typeof makeTerrainSurface>, surface?: Surface, roofAt?: RoofAt,
) {
  if (!Number.isFinite(point.lat) || !Number.isFinite(point.lon)) return;
  const { west, east, north, south } = terrain.bounds;
  if (point.lon < west || point.lon > east || point.lat > north || point.lat < south) return;
  const { x, z } = projector.xz(point.lon, point.lat);
  const ground = floor(x,z);
  if (!Number.isFinite(ground)) return;
  function top(x: number, z: number, y: number) {
    const road = surface?.(x, z, y);
    return road != null && Number.isFinite(road) ? Math.max(y, road) : y;
  }
  const y = top(x, z, ground);
  if (roofAt && indoor.has(point.service)) {
    const roof = roofAt(x, z);
    if (roof != null && Number.isFinite(roof) && roof > y + .2) {
      // Seat the ring just above the roof. Never inherit a slope from the
      // road underneath the building or move a point to a neighbouring roof.
      return new THREE.Matrix4().makeScale(1.25, 1.25, 1.25).setPosition(x, roof + .28, z);
    }
  }
  function slope(dx: number, dz: number) {
    function probe(sign: number) {
      const u = x + dx * sign, v = z + dz * sign;
      const local = floor(u, v);
      return local != null && Number.isFinite(local) ? top(u, v, local) : y;
    }
    const a = probe(-1), b = probe(1);
    return Math.max(Math.abs(a - y), Math.abs(b - y)) <= .42 ? (b - a) / 3 : 0;
  }
  const up = new THREE.Vector3(0, 1, 0);
  const normal = new THREE.Vector3(-slope(1.5, 0), 1, -slope(0, 1.5)).normalize();
  const tilt = new THREE.Quaternion().setFromUnitVectors(up, normal);
  const yaw = point.roadAngle;
  if (yaw != null && Number.isFinite(yaw)) {
    tilt.multiply(new THREE.Quaternion().setFromAxisAngle(up, yaw));
  }
  // Clear raised road edges under the mat and its fixed kerb surround.
  // Even if the centre is just off a ribbon, a low camera sees its near
  // edge first. The same probes apply before and after selection.
  let clearance = 0;
  if (point.service === "yellow") {
    const offset = new THREE.Vector3();
    function clearEdge(dx:number, dz:number) {
      offset.set(dx,0,dz).applyQuaternion(tilt);
      const u=x+offset.x, v=z+offset.z;
      const h=top(u, v, floor(u,v));
      if (Number.isFinite(h)) clearance=Math.max(clearance,h-y-offset.y);
    }
    for (const dx of [-2.8,-1.4,0,1.4,2.8]) for (const dz of [-1.68,0,1.68]) clearEdge(dx,dz);
    for (let i=0;i<16;i++) clearEdge(4.8*Math.cos(i*Math.PI/8),4.8*Math.sin(i*Math.PI/8));
  }
  // The road traffic paint and land-use layers sit at +0.35 m.
  return new THREE.Matrix4().makeRotationFromQuaternion(tilt).setPosition(x, y + .48 + clearance, z);
}

export function localGround(
  points: LocalPoint[],
  selected: string | undefined,
  terrain: TerrainGrid,
  projector: Projector,
  surface?: Surface,
  roofAt?: RoofAt,
): THREE.Group {
  const group = new THREE.Group();
  group.name = "local-ground";
  const batches = new Map<Stamp, Placement[]>();
  function push(kind: Stamp, item: Placement) {
    const batch = batches.get(kind);
    if (batch) batch.push(item);
    else batches.set(kind, [item]);
  }
  // Co-located machines share a single stamp, with the selected record taking
  // precedence. Keep close but distinct locations at their exact coordinates.
  const locations = new Map<string, LocalPoint>();
  for (const point of points) {
    const key = point.lon + "," + point.lat;
    if (!locations.has(key) || point.id === selected) locations.set(key, point);
  }
  const floor = makeTerrainSurface(terrain, projector);
  const items: Placement[] = [];
  for (const point of locations.values()) {
    const matrix = placement(point, terrain, projector, floor, surface, roofAt);
    if (matrix) items.push({ point, matrix });
  }

  // Include the selected rim in spacing, as well as the slightly larger
  // roof stamps. Neither stamp should cover its neighbour on selection.
  for (const item of items) {
    const { point, matrix } = item;
    const diameter = 10 * matrix.getMaxScaleOnAxis();
    let spacing = diameter;
    const here = matrix.elements;
    for (const other of items) {
      if (item === other) continue;
      const there = other.matrix.elements;
      const dx = here[12] - there[12], dz = here[14] - there[14];
      if (Math.abs(dx) < spacing && Math.abs(dz) < spacing) spacing = Math.min(spacing, Math.hypot(dx, dz));
    }
    if (spacing < diameter) matrix.scale(new THREE.Vector3().setScalar(spacing / diameter));
    const { service } = point;
    push(service === "yellow" || service === "ice" || service === "grit" ? service : "ring", item);
    if (point.id === selected) push("selected", item);
  }

  // No global caches or listeners. CityMap owns both the instance buffers and
  // their geometry/materials, and picks only direct children of this group.
  for (const [kind, batch] of batches) {
    const material = clay(0xffffff, {
      vertexColors: true, detail: .28, scale: .7, prints: 0, boil: 0, shine: .35,
    });
    material.userData.snowCover = .08;
    // Reuse a single skirt for the whole instanced batch, hidden underground
    // except at road cuts. No second draw call per location.
    let curbDepth=0;
    if (kind==="yellow") for (const {matrix} of batch) {
      const e=matrix.elements;
      const base=floor(e[12],e[14]);
      const road=surface?.(e[12],e[14],base);
      const h=road!=null && Number.isFinite(road) ? Math.max(road,base) : base;
      if (e[13]-h>.65) curbDepth=Math.max(curbDepth, e[13]-base+.2);
    }
    const mesh = new THREE.InstancedMesh(mould(kind,curbDepth), material, batch.length);
    mesh.name = "local-" + kind;
    mesh.userData.markers = batch.map(item => item.point);
    batch.forEach(({ matrix }, i) => mesh.setMatrixAt(i, matrix));
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    group.add(mesh);
  }
  return group;
}
