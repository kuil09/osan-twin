import { buildImmediately } from "./build-tasks";
import type { FeatureCollection, Geometry } from "geojson";
import * as THREE from "three";
import { createTrafficLines, type TrafficSpan } from "./traffic-lines";
import {
  clipLine,
  makeProjector,
  pointInRing,
  ringWithoutClose,
  sampleTerrain,
  signedArea,
  type LonLat,
  type Projector,
  type TerrainGrid,
  type XZ,
} from "@/lib/map/project";

type Ring = LonLat[];
type Poly = { outer: Ring; holes: Ring[] };

export type BuildingRecord = {
  n: string;
  c: string;
  h: number;
  hs: string;
  fl: number | null;
  e: number;
  d: string;
  rg_fl: number | null;
  rg_use: string;
  rg_year: number | null;
};

export type DongRecord = {
  name: string;
  population: number;
  households: number;
  area: number;
  center: XZ;
  centerY: number;
  rings: XZ[][];
};

export type MarkerRecord = {
  x: number;
  y: number;
  z: number;
  props: Record<string, string | number>;
};

// Linear colours of the roof caps, with warmer cream mixed into the walls.
const BUILDING_COLORS: Record<string, [number, number, number]> = {
  apartments: [0.98, 0.34, 0.09],
  commercial: [0.89, 0.28, 0.19],
  retail: [0.94, 0.36, 0.24],
  school: [0.30, 0.64, 0.39],
  kindergarten: [0.94, 0.62, 0.16],
  university: [0.26, 0.55, 0.42],
  industrial: [0.35, 0.50, 0.62],
  warehouse: [0.39, 0.53, 0.61],
  hospital: [0.94, 0.40, 0.39],
  medical: [0.94, 0.40, 0.39],
  religious: [0.55, 0.37, 0.69],
  church: [0.55, 0.37, 0.69],
  civic: [0.22, 0.52, 0.54],
  public: [0.22, 0.52, 0.54],
  library: [0.24, 0.56, 0.53],
  office: [0.34, 0.51, 0.69],
  residential: [0.86, 0.39, 0.24],
  house: [0.84, 0.32, 0.19],
};

const LANDUSE_COLORS: Record<string, [number, number, number]> = {
  landuse_park: [0.38, 0.73, 0.33],
  landuse_village_green: [0.5, 0.77, 0.36],
  natural_wood: [0.27, 0.58, 0.29],
  landuse_forest: [0.21, 0.48, 0.26],
  landuse_grass: [0.66, 0.76, 0.48],
  landuse_farmland: [0.86, 0.76, 0.42],
  landuse_farmyard: [0.82, 0.7, 0.42],
  landuse_residential: [0.86, 0.74, 0.58],
  landuse_industrial: [0.74, 0.66, 0.58],
  landuse_commercial: [0.84, 0.64, 0.52],
  landuse_retail: [0.84, 0.64, 0.52],
  landuse_construction: [0.78, 0.68, 0.5],
  landuse_cemetery: [0.7, 0.72, 0.58],
  landuse_railway: [0.62, 0.56, 0.5],
  landuse_religious: [0.76, 0.66, 0.74],
  landuse_education: [0.7, 0.78, 0.56],
  landuse_greenhouse_horticulture: [0.7, 0.8, 0.52],
  landuse_military: [0.66, 0.68, 0.52],
  landuse_brownfield: [0.7, 0.62, 0.52],
  landuse_yes: [0.8, 0.74, 0.62],
};

const ROAD_WIDTH: Record<string, number> = {
  motorway: 16,
  trunk: 13,
  primary: 11,
  secondary: 8.5,
  tertiary: 7,
  residential: 5.2,
  unclassified: 4.6,
  living_street: 4.2,
  service: 3.4,
  pedestrian: 2.6,
  footway: 1.8,
  path: 1.6,
  cycleway: 2.2,
  track: 2.4,
  steps: 1.6,
  standard_gauge: 4.5,
};

class Builder {
  private pos: Float32Array;
  private nor: Float32Array;
  private col: Float32Array;
  tri: number[] = [];

  constructor(triangles = 1024) {
    const length = Math.max(1, triangles) * 9;
    this.pos = new Float32Array(length);
    this.nor = new Float32Array(length);
    this.col = new Float32Array(length);
  }

  private grow(buffer: Float32Array) {
    const larger = new Float32Array(buffer.length * 2);
    larger.set(buffer);
    return larger;
  }

  addTri(
    a: [number, number, number],
    b: [number, number, number],
    c: [number, number, number],
    color: [number, number, number],
    id = -1,
  ) {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz) || 1;
    nx /= len;
    ny /= len;
    nz /= len;
    let offset = this.tri.length * 9;
    if (offset === this.pos.length) {
      this.pos = this.grow(this.pos);
      this.nor = this.grow(this.nor);
      this.col = this.grow(this.col);
    }
    for (let i = 0; i < 3; i++) {
      const point = i === 0 ? a : i === 1 ? b : c;
      this.pos[offset] = point[0];
      this.pos[offset + 1] = point[1];
      this.pos[offset + 2] = point[2];
      this.nor[offset] = nx;
      this.nor[offset + 1] = ny;
      this.nor[offset + 2] = nz;
      this.col[offset] = color[0];
      this.col[offset + 1] = color[1];
      this.col[offset + 2] = color[2];
      offset += 3;
    }
    this.tri.push(id);
  }

  geometry() {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.BufferAttribute(this.pos.subarray(0, this.tri.length * 9), 3));
    geometry.setAttribute("normal", new THREE.BufferAttribute(this.nor.subarray(0, this.tri.length * 9), 3));
    geometry.setAttribute("color", new THREE.BufferAttribute(this.col.subarray(0, this.tri.length * 9), 3));
    geometry.computeBoundingSphere();
    return geometry;
  }
}

function asPolys(geometry: Geometry): Poly[] {
  if (geometry.type === "Polygon") {
    return [{ outer: geometry.coordinates[0] as Ring, holes: geometry.coordinates.slice(1) as Ring[] }];
  }
  if (geometry.type === "MultiPolygon") {
    return geometry.coordinates.map((poly) => ({
      outer: poly[0] as Ring,
      holes: poly.slice(1) as Ring[],
    }));
  }
  return [];
}

function asLines(geometry: Geometry): Ring[] {
  if (geometry.type === "LineString") return [geometry.coordinates as Ring];
  if (geometry.type === "MultiLineString") return geometry.coordinates as Ring[];
  return [];
}

function projectRing(ring: Ring, projector: Projector): XZ[] {
  return ringWithoutClose(ring).map(([lon, lat]) => projector.xz(lon, lat));
}

function orient(points: XZ[], wantPositive: boolean) {
  const area = signedArea(points);
  if ((area >= 0) === wantPositive) return points;
  return points.slice().reverse();
}

function groundY(
  terrain: TerrainGrid,
  lon: number,
  lat: number,
  fallback: number,
) {
  return sampleTerrain(terrain, lon, lat) ?? fallback;
}

function drapePoint(
  projector: Projector,
  terrain: TerrainGrid,
  lon: number,
  lat: number,
  lift: number,
  fallback: number,
): [number, number, number] {
  const { x, z } = projector.xz(lon, lat);
  return [x, groundY(terrain, lon, lat, fallback) + lift, z];
}

function triangulate(outer: XZ[], holes: XZ[][]) {
  const contour = orient(outer, true).map((p) => new THREE.Vector2(p.x, p.z));
  const holeVecs = holes
    .filter((hole) => hole.length >= 3)
    .map((hole) => orient(hole, false).map((p) => new THREE.Vector2(p.x, p.z)));
  if (contour.length < 3) return [] as Array<[number, number, number]>;
  try {
    return THREE.ShapeUtils.triangulateShape(contour, holeVecs) as Array<[number, number, number]>;
  } catch {
    return [];
  }
}

function flatPoints(outer: XZ[], holes: XZ[][]) {
  return [...orient(outer, true), ...holes.filter((hole) => hole.length >= 3).flatMap((hole) => orient(hole, false))];
}

function addDrapedPolygon(
  builder: Builder,
  poly: Poly,
  projector: Projector,
  terrain: TerrainGrid,
  lift: number,
  color: [number, number, number],
  fallback: number,
) {
  const outer = projectRing(poly.outer, projector);
  const holes = poly.holes.map((hole) => projectRing(hole, projector));
  if (outer.length < 3) return;
  const faces = triangulate(outer, holes);
  const pts = flatPoints(outer, holes);
  const lonLat = [
    ...orientLonLat(poly.outer, projector, true),
    ...poly.holes.flatMap((hole) => orientLonLat(hole, projector, false)),
  ];
  for (const [ia, ib, ic] of faces) {
    const a = lonLat[ia];
    const b = lonLat[ib];
    const c = lonLat[ic];
    if (!a || !b || !c || !pts[ia] || !pts[ib] || !pts[ic]) continue;
    builder.addTri(
      drapePoint(projector, terrain, a[0], a[1], lift, fallback),
      drapePoint(projector, terrain, b[0], b[1], lift, fallback),
      drapePoint(projector, terrain, c[0], c[1], lift, fallback),
      color,
    );
  }
}

function orientLonLat(ring: Ring, projector: Projector, wantPositive: boolean) {
  const clean = ringWithoutClose(ring);
  const projected = clean.map(([lon, lat]) => projector.xz(lon, lat));
  const area = signedArea(projected);
  if ((area >= 0) === wantPositive) return clean;
  return clean.slice().reverse();
}

type RibbonStyle = "motorway" | "express" | "avenue" | "rail" | "stream" | "plain";
type RibbonPoint = [number, number, number];

// At Wondong the two through lanes and two frontage roads are only 6–8 m
// apart. Taper the diorama strokes, preserving every original centreline.
// The overpass exists (오산시의회 제308회 회의록 4124). The clearance is
// symbolic, like the other bridges, and is not a surveyed elevation.
type IcProfile = "through" | "frontage" | "approach" | "";
function icProfile(line: LonLat[], kind: string, name: string): IcProfile {
  if (kind !== "secondary" && kind !== "tertiary") return "";
  if (name === "동부대로" && kind === "secondary") {
    if (!line.some(([lon, lat]) => Math.abs(lon-127.07825)<.0006 && Math.abs(lat-37.14303)<.0035)) return "";
    return line.some(p => p[1] > 37.14349) && line.some(p => p[1] < 37.14267) ? "through" : "frontage";
  }
  if (name && name !== "원동로") return "";
  return line.some(([lon, lat]) => lon >= 127.07754 && lon <= 127.07838 && lat >= 37.14267 && lat <= 37.14349)
    ? "approach" : "";
}
function icScale(lat: number) {
  return THREE.MathUtils.smoothstep(Math.abs(lat - 37.14303), .0014, .0027) * .65 + .35;
}

function addRibbon(
  builder: Builder,
  line: LonLat[],
  width: number,
  lift: number,
  color: [number, number, number],
  projector: Projector,
  terrain: TerrainGrid,
  fallback: number,
  style: RibbonStyle = "plain",
  heights?: Map<LonLat, number>,
  profile: IcProfile = "",
) {
  if (line.length < 2) return;
  const half = width / 2;
  const pts = line.map(point => {
    const [lon, lat] = point;
    const { x, z } = projector.xz(lon, lat);
    return { x, z, y: heights?.get(point) ?? groundY(terrain, lon, lat, fallback) + lift };
  });
  const directions = pts.slice(1).map((p, i) => {
    const dx = p.x - pts[i].x;
    const dz = p.z - pts[i].z;
    const len = Math.hypot(dx, dz);
    return { x: -dz / (len || 1), z: dx / (len || 1), len };
  });
  // Share a bounded miter at every bend so the raised edges follow the road.
  const joints = pts.map((_, i) => {
    const a = directions[i - 1] ?? directions[i];
    const b = directions[i] ?? a;
    const scale = profile === "through" || profile === "frontage" ? icScale(line[i][1]) : 1;
    const k = half * scale / Math.max(0.65, 1 + a.x * b.x + a.z * b.z);
    return { x: (a.x + b.x) * k, z: (a.z + b.z) * k };
  });
  let distance = 0;
  for (let i = 0; i < directions.length; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];
    const { len } = directions[i];
    if (len < 0.4) continue;
    const u = joints[i];
    const v = joints[i + 1];
    function point(t: number, side: number, height: number): RibbonPoint {
      return [
        a.x + (b.x - a.x) * t + side * (u.x + (v.x - u.x) * t),
        a.y + (b.y - a.y) * t + height,
        a.z + (b.z - a.z) * t + side * (u.z + (v.z - u.z) * t),
      ];
    }
    function strip(left: number, right: number, y1: number, y2: number,
      paint: RibbonPoint, start = 0, end = 1) {
      const al = point(start, left, y1);
      const ar = point(start, right, y2);
      const bl = point(end, left, y1);
      const br = point(end, right, y2);
      builder.addTri(al, bl, br, paint);
      builder.addTri(al, br, ar, paint);
    }
    // Carry the phase over segment boundaries on winding roads and rivers.
    function stitch(period: number, size: number, radius: number, paint: RibbonPoint) {
      for (let x = -(distance % period); x < len; x += period) {
        if (x + size <= 0) continue;
        strip(radius, -radius, 0.22, 0.22, paint, Math.max(0, x / len), Math.min(1, (x + size) / len));
      }
    }
    // Split the centre strip so dashes and sleepers share the surface
    // rather than competing with it for depth at city-scale distances.
    function inlay(halfPeriod: number, radius: number, paint: RibbonPoint) {
      let start = 0;
      for (let tick = Math.floor(distance / halfPeriod); start < len; tick++) {
        const end = Math.min(len, (tick + 1) * halfPeriod - distance);
        strip(radius, -radius, 0, 0, tick % 2 ? color : paint, start / len, end / len);
        start = end;
      }
    }
    if (style === "motorway" || style === "express" || style === "avenue") {
      const express = style !== "avenue";
      const overpass = profile === "through" && Math.abs((line[i][1] + line[i+1][1]) / 2 - 37.14303) < .0013;
      for (const sign of [-1, 1]) {
        strip(sign * 0.08, sign * 0.82, 0, 0, color);
        strip(sign * 0.82, sign * 0.94, 0, 0.25, express ? [1, 0.74, 0.23] : [1, 0.88, 0.61]);
        strip(sign * 0.94, sign, 0.25, overpass ? -.65 : -lift - 1, express ? [0.67, 0.25, 0.13] : [0.55, 0.36, 0.28]);
      }
      inlay(express ? 17 : 13, 0.08, [1, 0.96, 0.8]);
    } else if (style === "rail") {
      for (const sign of [-1, 1]) {
        strip(sign * 0.46, sign * 0.7, 0, 0, [0.8, 0.77, 0.68]);
        strip(sign * 0.7, sign, 0, 0, color);
      }
      inlay(7, 0.46, [0.61, 0.4, 0.25]);
    } else {
      strip(1, -1, 0, 0, color);
      if (style === "stream") stitch(68, 21, 0.21, [0.53, 0.88, 0.94]);
    }
    distance += len;
  }
}

function insetRing(points: XZ[], dist: number): XZ[] | null {
  if (points.length < 3) return null;
  const ring = orient(points, true);
  const out: XZ[] = [];
  for (let i = 0; i < ring.length; i += 1) {
    const prev = ring[(i + ring.length - 1) % ring.length];
    const cur = ring[i];
    const next = ring[(i + 1) % ring.length];
    const e1x = cur.x - prev.x;
    const e1z = cur.z - prev.z;
    const e2x = next.x - cur.x;
    const e2z = next.z - cur.z;
    const l1 = Math.hypot(e1x, e1z) || 1;
    const l2 = Math.hypot(e2x, e2z) || 1;
    const n1x = -e1z / l1;
    const n1z = e1x / l1;
    const n2x = -e2z / l2;
    const n2z = e2x / l2;
    let nx = n1x + n2x;
    let nz = n1z + n2z;
    const nl = Math.hypot(nx, nz);
    if (nl < 1e-4) return null;
    nx /= nl;
    nz /= nl;
    const miter = 1 / Math.max(0.35, n1x * nx + n1z * nz);
    const d = Math.min(dist * miter, dist * 2.4);
    out.push({ x: cur.x + nx * d, z: cur.z + nz * d });
  }
  if (Math.abs(signedArea(out)) < Math.abs(signedArea(ring)) * 0.25) return null;
  return out;
}

function footprintBase(
  terrain: TerrainGrid,
  ring: Ring,
  fallback: number,
) {
  const clean = ringWithoutClose(ring);
  let min = Infinity;
  const step = Math.max(1, Math.floor(clean.length / 10));
  for (let i = 0; i < clean.length; i += step) {
    const y = sampleTerrain(terrain, clean[i][0], clean[i][1]);
    if (y != null) min = Math.min(min, y);
  }
  const lon = clean.reduce((sum, p) => sum + p[0], 0) / clean.length;
  const lat = clean.reduce((sum, p) => sum + p[1], 0) / clean.length;
  const mid = sampleTerrain(terrain, lon, lat);
  if (mid != null) min = Math.min(min, mid);
  if (!Number.isFinite(min)) min = fallback;
  return min - 0.25;
}

export function buildTerrain(terrain: TerrainGrid, projector: Projector) {
  const { rows, cols, bounds, values_dm } = terrain;
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const min = terrain.elevation_stats_m.min;
  const max = terrain.elevation_stats_m.max;
  for (let r = 0; r < rows; r += 1) {
    const lat = bounds.north - (r / (rows - 1)) * (bounds.north - bounds.south);
    for (let c = 0; c < cols; c += 1) {
      const lon = bounds.west + (c / (cols - 1)) * (bounds.east - bounds.west);
      const { x, z } = projector.xz(lon, lat);
      const y = values_dm[r * cols + c] / 10;
      positions.push(x, y, z);
      const t = (y - min) / Math.max(1, max - min);
      colors.push(0.60 - t * 0.42, 0.73 - t * 0.18, 0.33 - t * 0.19);
    }
  }
  for (let r = 0; r < rows - 1; r += 1) {
    for (let c = 0; c < cols - 1; c += 1) {
      const a = r * cols + c;
      const b = a + 1;
      const d = a + cols;
      const e = d + 1;
      indices.push(a, d, b, b, d, e);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();

  // A clay slab under the DEM so the miniature has a cut edge on the table.
  const slab = new Builder();
  const edge: Array<[number, number, number]> = [];
  const pushEdge = (r: number, c: number) => {
    const i = (r * cols + c) * 3;
    edge.push([positions[i], positions[i + 1], positions[i + 2]]);
  };
  for (let c = 0; c < cols; c += 1) pushEdge(0, c);
  for (let r = 1; r < rows; r += 1) pushEdge(r, cols - 1);
  for (let c = cols - 2; c >= 0; c -= 1) pushEdge(rows - 1, c);
  for (let r = rows - 2; r >= 1; r -= 1) pushEdge(r, 0);
  const floor = min - 18;
  const clay: [number, number, number] = [0.72, 0.55, 0.4];
  for (let i = 0; i < edge.length; i += 1) {
    const a = edge[i];
    const b = edge[(i + 1) % edge.length];
    slab.addTri([a[0], a[1], a[2]], [b[0], floor, b[2]], [a[0], floor, a[2]], clay);
    slab.addTri([a[0], a[1], a[2]], [b[0], b[1], b[2]], [b[0], floor, b[2]], clay);
  }
  return { terrain: geometry, slab: slab.geometry() };
}

export function buildLanduse(
  collection: FeatureCollection,
  terrain: TerrainGrid,
  projector: Projector,
) {
  const builder = new Builder();
  const fallback = terrain.elevation_stats_m.min;
  for (const feature of collection.features) {
    const type = String(feature.properties?.type ?? "");
    const color = LANDUSE_COLORS[type] ?? [0.8, 0.74, 0.62];
    for (const poly of asPolys(feature.geometry)) {
      addDrapedPolygon(builder, poly, projector, terrain, 0.35, color, fallback);
    }
  }
  return builder.geometry();
}

export function buildWater(
  collection: FeatureCollection,
  terrain: TerrainGrid,
  projector: Projector,
) {
  const builder = new Builder();
  const fallback = terrain.elevation_stats_m.min;
  const polygonNames = new Set(
    collection.features
      .filter((feature) => feature.geometry.type === "Polygon" || feature.geometry.type === "MultiPolygon")
      .map((feature) => String(feature.properties?.name ?? "")),
  );
  const water: [number, number, number] = [0.15, 0.58, 0.77];
  const stream: [number, number, number] = [0.12, 0.52, 0.73];
  for (const feature of collection.features) {
    const name = String(feature.properties?.name ?? "");
    if (feature.geometry.type === "Polygon" || feature.geometry.type === "MultiPolygon") {
      for (const poly of asPolys(feature.geometry)) {
        addDrapedPolygon(builder, poly, projector, terrain, 1, water, fallback);
        for (const edge of [poly.outer, ...poly.holes]) {
          for (const part of clipLine(edge, terrain.bounds)) {
            addRibbon(builder, part, 4, 1.35, [0.46, 0.83, 0.85], projector, terrain, fallback);
          }
        }
      }
      continue;
    }
    // A river that already has a water polygon is shown as that body.
    // Its centreline also runs past the city, and drawing it as a stroke reads as a cut across the map.
    if (polygonNames.has(name) && name !== "water_river" && name !== "water_stream" && name !== "natural_water") {
      continue;
    }
    const width = feature.properties?.type === "water_river" ? 14 : 7;
    for (const line of asLines(feature.geometry)) {
      for (const part of clipLine(line, terrain.bounds)) {
        addRibbon(builder, part, width, 1.2, stream, projector, terrain, fallback, "stream");
      }
    }
  }
  return builder.geometry();
}

// Merge compatible runs at unambiguous endpoints only. Neither proximity
// nor an apparent intersection in plan view establishes connectivity.
function roadRuns(lines: LonLat[][]) {
  const ends = new Map<string, LonLat[][]>();
  for (const line of lines) {
    for (const point of [line[0], line[line.length - 1]]) {
      const key = point.join(",");
      const matches = ends.get(key) ?? [];
      matches.push(line);
      ends.set(key, matches);
    }
  }
  const unused = new Set(lines);
  const runs: LonLat[][] = [];
  for (const line of lines) {
    if (!unused.delete(line)) continue;
    const run = line.slice();
    for (let side = 0; side < 2; side++) {
      run.reverse();
      for (;;) {
        const key = run[run.length - 1].join(",");
        const options = ends.get(key)!;
        if (options.length !== 2) break;
        const next = options.find(candidate => unused.has(candidate));
        if (!next) break;
        unused.delete(next);
        const ordered = next[0].join(",") === key ? next : next.slice().reverse();
        run.push(...ordered.slice(1));
      }
    }
    runs.push(run);
  }
  return runs;
}

export function buildRoads(...args: Parameters<typeof roadSteps>) {
  return buildImmediately(roadSteps(...args));
}

export function* roadSteps(
  collection: FeatureCollection,
  terrain: TerrainGrid,
  projector: Projector,
) {
  const roads = new Builder(collection.features.length * 32), rails = new Builder(collection.features.length * 3);
  const fallback = terrain.elevation_stats_m.min;
  const groups = new Map<string, { lines: LonLat[][]; rail: boolean; style: RibbonStyle; road: string;
    color: RibbonPoint; width: number; lift: number; profile: IcProfile }>();
  // Preserve OSM overpasses when roadRuns merges adjacent ways. Grouping the
  // whole route by name alone would put both decks at the same height at a JC.
  const bridges = new Set<string>();
  let work = 0;
  for (const feature of collection.features) {
    if (++work % 256 === 0) yield;
    const props = feature.properties ?? {};
    const rail = props.st === "rail";
    const motorway = props.c === "motorway";
    const express = props.c === "trunk";
    const primary = props.c === "primary";
    const lines = asLines(feature.geometry);
    const profile = lines.length === 1 ? icProfile(lines[0], props.c, props.n) : "";
    const approach = profile === "approach";
    const avenue = primary || props.c === "secondary" || approach;
    const mainline = motorway && props.n && !props.link;
    const style: RibbonStyle = rail ? "rail" : mainline ? "motorway" : express ? "express" : avenue ? "avenue" : "plain";
    const width = rail ? 7 : motorway ? (mainline ? 14 : 8) : express ? 32 : primary ? 24 : approach ? 8 : avenue ? 17 : ROAD_WIDTH[String(props.c ?? "")] ?? 4;
    const lift = rail ? 3 : motorway ? (mainline ? 6 : 3.5) : express ? 5.2 : primary ? 4 : avenue ? 3.5 : 2.7;
    const color: RibbonPoint = rail ? [0.45, 0.34, 0.28] : express || motorway ? [0.055, 0.14, 0.23]
      : primary ? [0.14, 0.24, 0.32] : avenue ? [0.26, 0.34, 0.39] : [0.93, 0.88, 0.78];
    // IC ramps can carry a road name, but the mainline measurement doesn't describe them.
    const key = `${props.st}/${props.c}/${props.n ?? ""}/${props.link ? "ramp" : ""}/${profile}`;
    const road = props.st === "road" && !props.link && !["cycleway", "path", "pedestrian", "footway", "steps", "track"].includes(props.c)
      ? String(props.n ?? "").trim() : "";
    const group = groups.get(key) ?? { lines: [] as LonLat[][], rail, style, width, lift, color, road, profile };
    for (const line of lines) {
      if (line.length < 2) continue;
      group.lines.push(line);
      if (motorway && props.bridge) for (let i = 1; i < line.length; i++) {
        bridges.add(`${line[i - 1]}/${line[i]}`);
        bridges.add(`${line[i]}/${line[i - 1]}`);
      }
    }
    groups.set(key, group);
  }
  // Match the actual terrain triangles (a,d,b and b,d,e), not the
  // bilinear heightfield, which can differ by metres on a saddle.
  const { bounds, cols, rows, values_dm } = terrain;
  const origin = projector.xz(bounds.west, bounds.north);
  const corner = projector.xz(bounds.east, bounds.south);
  function surface(x: number, z: number) {
    const u = Math.min(cols - 1, Math.max(0, (x - origin.x) * (cols - 1) / (corner.x - origin.x)));
    const v = Math.min(rows - 1, Math.max(0, (z - origin.z) * (rows - 1) / (corner.z - origin.z)));
    const c = Math.min(Math.floor(u), cols - 2), r = Math.min(Math.floor(v), rows - 2);
    const i = r * cols + c, fx = u - c, fz = v - r;
    return (fx + fz <= 1
      ? values_dm[i] * (1 - fx - fz) + values_dm[i + 1] * fx + values_dm[i + cols] * fz
      : values_dm[i + cols + 1] * (fx + fz - 1) + values_dm[i + 1] * (1 - fz) + values_dm[i + cols] * (1 - fx)) / 10;
  }
  const heights = new Map<LonLat, number>();
  const nodes = new Map<string, { point: LonLat; width: number; color: RibbonPoint; rail: boolean; count: number }>();
  // Intern the original endpoints before joining. A through route can
  // continue across a junction while sharing its height with a branch.
  for (const { lines, rail, width: nominal, color, profile } of groups.values()) {
    for (const line of lines) for (const point of [line[0], line[line.length - 1]]) {
      const width = profile === "through" || profile === "frontage" ? nominal * icScale(point[1]) : nominal;
      const key = `${rail}/${point}`;
      const node = nodes.get(key) ?? { point, width, color, rail, count: 0 };
      if (width > node.width) Object.assign(node, { width, color });
      node.count++;
      nodes.set(key, node);
    }
  }
  for (const group of groups.values()) {
    const { width, lift, rail } = group;
    const runs = roadRuns(group.lines);
    group.lines = [];
    for (const run of runs) for (const part of clipLine(run, terrain.bounds)) {
      if (++work % 128 === 0) yield;
      const samples: LonLat[] = [];
      const elevated = new Set<number>();
      for (let i = 0; i < part.length; i++) {
        const point = nodes.get(`${rail}/${part[i]}`)?.point ?? part[i];
        if (i) {
          const prev = part[i - 1];
          const a = projector.xz(...prev), b = projector.xz(...point);
          const steps = Math.ceil(Math.hypot(a.x - b.x, a.z - b.z) / 46);
          if (!steps) continue;
          if (bridges.size && bridges.has(`${prev}/${part[i]}`)) {
            for (let j = 0; j <= steps; j++) elevated.add(samples.length - 1 + j);
          }
          for (let n = 1; n < steps; n++) samples.push([
            prev[0] + (point[0] - prev[0]) * n / steps, prev[1] + (point[1] - prev[1]) * n / steps,
          ]);
        }
        samples.push(point);
      }
      const clearance = (x: number, z: number) => {
        const half = width / 2;
        return Math.max(surface(x, z) + lift, Math.max(
          surface(x - half, z - half), surface(x - half, z + half),
          surface(x + half, z - half), surface(x + half, z + half),
        ) + 2);
      };
      const points = samples.map(point => projector.xz(...point));
      const deck = points.map(({ x, z }) => clearance(x, z));
      if (elevated.size) {
        // Symbolic vertical clearance, easing back into the regular road.
        // The underlying coordinates and the continuous ribbon stay intact.
        const offset: number[] = points.map((_, i) => elevated.has(i) ? 6 : 0);
        const ease = (i: number, j: number) => {
          const a = points[i], b = points[j];
          offset[i] = Math.max(offset[i], offset[j] - Math.hypot(a.x - b.x, a.z - b.z) * .12);
        };
        for (let i = 1; i < points.length; i++) ease(i, i - 1);
        for (let i = points.length - 2; i >= 0; i--) ease(i, i + 1);
        for (let i = 0; i < points.length; i++) deck[i] += offset[i];
      }
      for (let i = 1; i < samples.length; i++) {
        const a = points[i - 1], b = points[i];
        let raise = 0;
        const checks = Math.ceil(Math.hypot(a.x - b.x, a.z - b.z) / 7);
        for (let step = 1; step < checks; step++) {
          const t = step / checks;
          const required = clearance(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
          raise = Math.max(raise, required - (deck[i - 1] * (1 - t) + deck[i] * t));
        }
        deck[i - 1] += raise;
        deck[i] += raise;
      }
      if (group.profile === "through") {
        for (let i = 0; i < samples.length; i++) {
          deck[i] += 6 * (1 - THREE.MathUtils.smoothstep(Math.abs(samples[i][1] - 37.14303), .00042, .0013));
        }
      }
      samples.forEach((point, i) => heights.set(point, Math.max(deck[i], heights.get(point) ?? -Infinity)));
      group.lines.push(samples);
    }
  }
  const traffic = new Builder();
  const spans: TrafficSpan[] = [];
  for (const { lines, width, lift, color, rail, style, road, profile } of groups.values()) {
    for (const line of lines) {
      if (++work % 128 === 0) yield;
      addRibbon(rail ? rails : roads, line, width, lift, color, projector, terrain, fallback, style, heights, profile);
    }
    if (!road || road === "-") continue;
    // A plain strip shares the deck's samples, joint miters and junction heights.
    const start = traffic.tri.length * 3;
    const stripe = Math.min(5, width * .32);
    for (const line of lines) addRibbon(traffic, line, stripe, lift, color, projector, terrain, fallback, "plain", heights, profile);
    const end = traffic.tri.length * 3;
    if (end > start) spans.push({ road, start, end });
  }
  for (const { point, width, color, rail, count } of nodes.values()) {
    if (++work % 256 === 0) yield;
    if (count < 2 || !heights.has(point)) continue;
    const { x, z } = projector.xz(...point);
    const y = heights.get(point)!;
    const radius = width * .48;
    const edge = (angle: number): RibbonPoint => [x + Math.cos(angle) * radius, y, z + Math.sin(angle) * radius];
    for (let i = 0; i < 8; i++) (rail ? rails : roads).addTri(
      [x, y + .1, z], edge(i * Math.PI / 4), edge((i + 1) * Math.PI / 4), color,
    );
  }
  const { BufferAttribute, DynamicDrawUsage, Mesh, MeshBasicMaterial, DoubleSide, Color } = THREE;
  return {
    roads: roads.geometry(), rails: rails.geometry(),
    traffic: createTrafficLines(traffic.geometry(), spans, {
      BufferAttribute, DynamicDrawUsage, Mesh, MeshBasicMaterial, DoubleSide, Color,
    }),
  };
}

type ClayTone = [number, number, number];
// A short, warm palette for unclassified low-rise blocks. The colour is
// tied to an existing corner so changing the order of features cannot flicker.
const lowRoofs: ClayTone[] = [
  [.78,.29,.17], [.89,.44,.23], [.46,.58,.53], [.84,.36,.22],
  [.72,.42,.31], [.79,.31,.20], [.39,.51,.61], [.88,.52,.28],
  [.68,.35,.27], [.80,.43,.26], [.75,.49,.35], [.84,.33,.18],
];
function streetRoof(lon: number, lat: number) {
  const hash = Math.imul(Math.round(lon * 100000), 73856093) ^ Math.imul(Math.round(lat * 100000), 19349663);
  return lowRoofs[(hash >>> 0) % lowRoofs.length];
}

const towerTones: ClayTone[] = [
  [0.13, 0.48, 0.48], [0.87, 0.31, 0.20], [0.24, 0.44, 0.74],
  [0.87, 0.54, 0.14], [0.51, 0.33, 0.64], [0.32, 0.57, 0.28],
];

// Fit the lift room inside a roof triangle's incircle. This also works on
// L-shaped towers where the footprint centroid can be outside the building.
function liftRoom(points: XZ[], faces: number[][]) {
  let radius = 1.3;
  let center: XZ | null = null;
  for (const [i, j, k] of faces) {
    const a = points[i], b = points[j], c = points[k];
    const u = Math.hypot(b.x - c.x, b.z - c.z);
    const v = Math.hypot(a.x - c.x, a.z - c.z);
    const w = Math.hypot(a.x - b.x, a.z - b.z);
    const perimeter = u + v + w;
    const r = Math.abs((b.x - a.x) * (c.z - a.z) - (b.z - a.z) * (c.x - a.x)) / perimeter;
    if (!(r > radius)) continue;
    radius = r;
    center = {
      x: (u * a.x + v * b.x + w * c.x) / perimeter,
      z: (u * a.z + v * b.z + w * c.z) / perimeter,
    };
  }
  if (!center) return null;
  const angle = Math.atan2(points[1].z - points[0].z, points[1].x - points[0].x);
  const span = Math.min(4.6, radius);
  const dx = Math.cos(angle) * span, dz = Math.sin(angle) * span;
  const { x, z } = center;
  return {
    height: Math.min(3.1, span * 0.95),
    ring: (y: number, scale: number) => [[-0.8,-0.54], [0.8,-0.54], [0.8,0.54], [-0.8,0.54]]
      .map(([u,v]): [number, number, number] => [x + scale * (u * dx - v * dz), y, z + scale * (v * dx + u * dz)]),
  };
}

export function buildBuildings(...args: Parameters<typeof buildingSteps>) {
  return buildImmediately(buildingSteps(...args));
}

export function* buildingSteps(
  collection: FeatureCollection,
  terrain: TerrainGrid,
  projector: Projector,
) {
  // Four walls, bevels and a roof typically need about 20 triangles per building.
  const builder = new Builder(collection.features.length * 24);
  const records: BuildingRecord[] = [];
  const wallStarts: number[] = [];
  for (const feature of collection.features) {
    const props = feature.properties ?? {};
    const id = records.length;
    if (id && id % 256 === 0) yield;
    const height = Number(props.h);
    const ground = Number(props.e);
    const rgFl = props.rg_fl == null || props.rg_fl === "" ? null : Number(props.rg_fl);
    const rgYear = props.rg_year == null || props.rg_year === "" ? null : Number(props.rg_year);
    records.push({
      n: props.n ? String(props.n) : "",
      c: String(props.c ?? ""),
      h: height,
      hs: String(props.hs ?? ""),
      fl: props.fl == null ? null : Number(props.fl),
      e: ground,
      d: String(props.d ?? ""),
      rg_fl: rgFl != null && Number.isFinite(rgFl) ? rgFl : null,
      rg_use: props.rg_use ? String(props.rg_use) : "",
      rg_year: rgYear != null && Number.isFinite(rgYear) ? rgYear : null,
    });
    const tower = records[id].c === "apartments";
    const canopy = records[id].c === "roof";
    const [lon, lat] = feature.geometry.type === "Polygon" ? feature.geometry.coordinates[0][0] : [0, 0];
    // Neighbouring blocks share a colour family, independent of data ordering.
    const district = Math.abs(Math.floor(lon * 320) * 7 + Math.floor(lat * 400) * 5);
    const roof: ClayTone = tower ? towerTones[district % towerTones.length] :
      height <= 18 && ["yes","residential","house"].includes(records[id].c) ? streetRoof(lon, lat) :
      BUILDING_COLORS[records[id].c] ?? [0.79, 0.27, 0.15];
    const color: [number, number, number] = [
      0.58 + roof[0] * 0.40,
      0.46 + roof[1] * 0.40,
      0.34 + roof[2] * 0.40,
    ];
    for (const poly of asPolys(feature.geometry)) {
      const outerLon = ringWithoutClose(poly.outer);
      if (outerLon.length < 3) continue;
      const base = footprintBase(terrain, poly.outer, Number.isFinite(ground) ? ground : terrain.elevation_stats_m.min);
      // A roof spans sloping ground. Measure its symbolic clearance from
      // the high end, while the posts still extend to the lowest corner.
      const datum = canopy && props.hs === "estimated_default"
        ? outerLon.reduce((y, p) => Math.max(y, sampleTerrain(terrain, ...p) ?? base), base) : base;
      const summit = datum + (Number.isFinite(height) ? height : 6);
      const outer = orient(projectRing(poly.outer, projector), true);
      const holes = poly.holes.map((hole) => orient(projectRing(hole, projector), false));
      const chamfer = canopy ? .35 : Math.min(tower ? 1.35 : 2.1, Math.max(0.7, (summit - base) * 0.13));
      const inset = holes.length === 0 ? insetRing(outer, chamfer) : null;
      const roofRing = inset ?? outer;
      const faces = triangulate(roofRing, inset ? [] : holes);
      const pts = flatPoints(roofRing, inset ? [] : holes);
      const room = tower && height >= 12 ? liftRoom(pts, faces) : null;
      const top = summit - (room?.height ?? 0);
      const wallTop = inset ? top - chamfer : top;
      if (room) {
        const foot = room.ring(top, 1);
        const lip = room.ring(summit - room.height * 0.32, 0.94);
        const cap = room.ring(summit, 0.67);
        for (let i = 0; i < 4; i++) {
          const j = (i + 1) % 4;
          builder.addTri(foot[i], foot[j], lip[j], color, id);
          builder.addTri(foot[i], lip[j], lip[i], color, id);
          builder.addTri(lip[i], lip[j], cap[j], roof, id);
          builder.addTri(lip[i], cap[j], cap[i], roof, id);
        }
        builder.addTri(cap[0], cap[1], cap[2], roof, id);
        builder.addTri(cap[0], cap[2], cap[3], roof, id);
      }

      const addWalls = (ring: XZ[], y0: number, y1: number) => {
        for (let i = 0; i < ring.length; i += 1) {
          const a = ring[i];
          const b = ring[(i + 1) % ring.length];
          const paint = tower && Math.hypot(a.x - b.x, a.z - b.z) < 8 ? roof : color;
          wallStarts.push(builder.tri.length * 3);
          builder.addTri([a.x, y0, a.z], [b.x, y0, b.z], [b.x, y1, b.z], paint, id);
          builder.addTri([a.x, y0, a.z], [b.x, y1, b.z], [a.x, y1, a.z], paint, id);
        }
      };
      // Open-sided roofs (including both toll plazas) must not extrude
      // full-height facades across traffic. Keep posts at the outer ends.
      const underside = canopy ? Math.max(base, wallTop - .55) : base;
      addWalls(outer, underside, wallTop);
      for (const hole of holes) addWalls(hole, underside, top);
      if (canopy) {
        const centre = outer.reduce((c,p) => ({x:c.x+p.x/outer.length,z:c.z+p.z/outer.length}), {x:0,z:0});
        const radius = (p: XZ) => Math.hypot(p.x-centre.x,p.z-centre.z);
        const limit = Math.max(...outer.map(radius)) * .85;
        for (const p of outer) {
          if (radius(p) < limit) continue;
          const f = .8 / Math.max(1, radius(p));
          const x = p.x + (centre.x-p.x)*f, z = p.z + (centre.z-p.z)*f;
          addWalls(Array.from({length: 6}, (_,i) => ({
            x: x + .38*Math.cos(i*Math.PI/3), z: z + .38*Math.sin(i*Math.PI/3),
          })), base, underside);
        }
      }

      if (inset) {
        for (let i = 0; i < outer.length; i += 1) {
          const a = outer[i];
          const b = outer[(i + 1) % outer.length];
          const ia = inset[i];
          const ib = inset[(i + 1) % inset.length];
          builder.addTri([a.x, wallTop, a.z], [b.x, wallTop, b.z], [ib.x, top, ib.z], roof, id);
          builder.addTri([a.x, wallTop, a.z], [ib.x, top, ib.z], [ia.x, top, ia.z], roof, id);
        }
      }

      for (const [ia, ib, ic] of faces) {
        const a = pts[ia];
        const b = pts[ib];
        const c = pts[ic];
        if (!a || !b || !c) continue;
        builder.addTri([a.x, top, a.z], [b.x, top, b.z], [c.x, top, c.z], roof, id);
        if (canopy) builder.addTri([a.x, underside, a.z], [c.x, underside, c.z], [b.x, underside, b.z], color, id);
      }
    }
  }
  const geometry = builder.geometry();
  const positions = geometry.getAttribute("position");
  const colors = geometry.getAttribute("color");
  // One byte per axis. Wall quads are stored as ABC, ACD. All other faces
  // keep zero UVs, so their roof clay is untouched by the window pattern.
  const uv = new THREE.BufferAttribute(new Uint8Array(positions.count * 2), 2);
  for (const i of wallStarts) {
    const width = Math.hypot(positions.getX(i + 1) - positions.getX(i), positions.getZ(i + 1) - positions.getZ(i));
    const height = positions.getY(i + 2) - positions.getY(i);
    const record = records[builder.tri[i / 3]];
    const tower = record.c === "apartments";
    const shortWall = !tower && record.h <= 18 && width >= 1.7 && height >= 2.3;
    const cols = Math.min(127, Math.max(shortWall ? 1 : 0, Math.round(width / (tower ? 3.8 : 4.8))));
    const rows = Math.min(255, Math.round(tower ? record.rg_fl || record.fl || height / 3.2 : height / 4));
    if (cols && rows) {
      // Reserve the high bit of U for towers without another vertex buffer.
      const start = tower ? 128 : 0;
      uv.setXY(i, start, 0);
      uv.setXY(i + 1, start + cols, 0);
      uv.setXY(i + 2, start + cols, rows);
      uv.setXY(i + 3, start, 0);
      uv.setXY(i + 4, start + cols, rows);
      uv.setXY(i + 5, start, rows);
    }
    // Baked contact shading at street level, also on phones without shadows.
    const r = colors.getX(i) * 0.69;
    const g = colors.getY(i) * 0.63;
    const b = colors.getZ(i) * 0.60;
    colors.setXYZ(i, r, g, b);
    colors.setXYZ(i + 1, r, g, b);
    colors.setXYZ(i + 3, r, g, b);
  }
  geometry.setAttribute("uv", uv);
  return {
    geometry,
    pick: Uint32Array.from(builder.tri),
    records,
  };
}

// Keep claymation's shader and its lighting. Fade the moulded windows before
// they fall below a few pixels, preventing shimmer when panning across town.
export function buildingClay(material: THREE.MeshPhysicalMaterial) {
  const compile = material.onBeforeCompile;
  const key = material.customProgramCacheKey();
  material.customProgramCacheKey = () => key + "-tower";
  material.onBeforeCompile = function (shader, renderer) {
    compile.call(this, shader, renderer);
    shader.vertexShader = "varying vec2 vFacade;\n" + shader.vertexShader.replace(
      "#include <begin_vertex>", "#include <begin_vertex>\nvFacade = uv;",
    );
    shader.fragmentShader = "varying vec2 vFacade;\n" + shader.fragmentShader.replace(
      "#include <color_fragment>", `#include <color_fragment>
      vec2 pixel = fwidth(vFacade);
      float footprint = max(pixel.x, pixel.y);
      bool tower = vFacade.x > 127.5;
      float detailFade = 1.0 - smoothstep(0.17, 0.56, footprint);
      // Group adjacent floors into broader glazed bands at neighbourhood scale.
      if (tower && footprint > 0.16) {
        float weight = smoothstep(0.16, 0.45, footprint) * (1.0 - smoothstep(0.78, 1.55, footprint));
        float band = smoothstep(0.22, 0.76, 0.5 + 0.5 * cos(vFacade.y * 1.57));
        diffuseColor.rgb *= mix(vec3(1.0), vec3(0.45,0.65,0.76), weight * band);
      }
      if (footprint > 0.0 && detailFade > 0.0) {
        vec2 cell = fract(vFacade) - vec2(0.5, 0.53);

        vec2 corner = max(abs(cell) - (tower ? vec2(0.25, 0.20) : vec2(0.175, 0.16)), 0.0);
        float radius = length(corner);
        float aa = max(0.006, footprint * 0.5);
        float rim = 1.0 - smoothstep(0.128 - aa, 0.128 + aa, radius);
        float glass = 1.0 - smoothstep(0.078 - aa, 0.078 + aa, radius);
        vec3 frame = mix(vec3(1.0, 0.92, 0.75), vec3(0.52, 0.34, 0.22), smoothstep(0.0, 0.24, cell.y));
        vec3 pane = mix(vec3(0.29, 0.57, 0.65), vec3(0.055, 0.16, 0.24), cell.y + 0.5);
        pane += 0.32 * (1.0 - smoothstep(0.025, 0.075 + aa, length(cell - vec2(-0.12, 0.10))));
        if (tower) {
          float bay = mod(floor(vFacade.x), 3.0);
          float stripe = 1.0 - smoothstep(0.38 - aa, 0.38 + aa, abs(cell.x));
          if (bay < 1.0) diffuseColor.rgb *= 1.0 - 0.24 * stripe * detailFade;
          float mullion = 1.0 - smoothstep(0.018 - aa, 0.018 + aa, abs(cell.x));
          pane = mix(pane, vec3(0.95, 0.85, 0.68), mullion);
        } else {
          // Clay sill below each pane. Fade before it becomes sub-pixel.
          vec2 ledge = abs(cell - vec2(0.0, -0.28)) - vec2(0.26, 0.035);
          float sill = 1.0 - smoothstep(0.02-aa, 0.055+aa, max(ledge.x, ledge.y));
          diffuseColor.rgb = mix(diffuseColor.rgb, vec3(.98,.78,.52), sill * detailFade);
        }
        diffuseColor.rgb = mix(diffuseColor.rgb, mix(frame, pane, glass), rim * detailFade);
        if (tower) {
          vec2 edge = max(abs(cell - vec2(0.0, -0.24)) - vec2(0.33, 0.036), 0.0);
          float balcony = 1.0 - smoothstep(0.07 - aa, 0.07 + aa, length(edge));
          vec3 glaze = mix(vec3(0.24, 0.38, 0.42), vec3(1.0, 0.91, 0.74), smoothstep(-0.30, -0.18, cell.y));
          diffuseColor.rgb = mix(diffuseColor.rgb, glaze, balcony * detailFade);
        }
      }`,
    ).replace(
      "#include <opaque_fragment>", `#include <opaque_fragment>
      // The target is opaque; its final alpha is restored in the lens pass.
      // Only actual visible walls contribute, so masked hosts leave no mark.
      gl_FragColor.a = footprint > 0.0 ? smoothstep(.1, 2.4, vFacade.y) : 1.0;`,
    );
  };
  return material;
}

export function buildDongs(
  collection: FeatureCollection,
  terrain: TerrainGrid,
  projector: Projector,
) {
  const records: DongRecord[] = [];
  const fallback = terrain.elevation_stats_m.min;
  for (const feature of collection.features) {
    const props = feature.properties ?? {};
    const rings: XZ[][] = [];
    for (const poly of asPolys(feature.geometry)) {
      rings.push(projectRing(poly.outer, projector));
    }
    const center = props.center as [number, number] | undefined;
    const lon = center?.[1] ?? projector.lon0;
    const lat = center?.[0] ?? projector.lat0;
    const xz = projector.xz(lon, lat);
    records.push({
      name: String(props.name ?? ""),
      population: Number(props.population_2026_11 ?? 0),
      households: Number(props.households_2026_11 ?? 0),
      area: Number(props.area_km2 ?? 0),
      center: xz,
      centerY: groundY(terrain, lon, lat, fallback) + 40,
      rings,
    });
  }
  return { records };
}

export function buildFlood(
  cells: number[][],
  terrain: TerrainGrid,
  projector: Projector,
) {
  const builder = new Builder();
  const fallback = terrain.elevation_stats_m.min;
  // Samples are incomplete (especially the medium class). Avoid filling
  // nominal 60 m squares: the actual east/west pitch is only about 49 m.
  // A single batch of individual symbols, with no implied area or depth.
  const high = new THREE.Color(0x783b96).toArray() as ClayTone;
  const medium = new THREE.Color(0x168375).toArray() as ClayTone;
  for (const [id, [lat, lon, level]] of cells.entries()) {
    const point = (dx: number, dz: number) => drapePoint(
      projector, terrain, lon + dx / (111320 * Math.cos(lat * Math.PI / 180)),
      lat - dz / 111320, 1.1, fallback,
    );
    if (level === 2) {
      builder.addTri(point(0,-23),point(-22,17),point(22,17),high,id);
    } else if (level === 1) {
      const center = point(0,0);
      const rim = Array.from({length:8}, (_, i) =>
        point(16*Math.cos(i*Math.PI/4),16*Math.sin(i*Math.PI/4)));
      rim.forEach((a,i) => builder.addTri(center,rim[(i+1)%8],a,medium,id));
    }
  }
  const geometry = builder.geometry();
  geometry.userData.samples = Uint32Array.from(builder.tri);
  return geometry;
}

export function markersFromPoints(
  features: Array<{ lon: number; lat: number; props: Record<string, string | number> }>,
  terrain: TerrainGrid,
  projector: Projector,
  lift: number,
): MarkerRecord[] {
  const fallback = terrain.elevation_stats_m.min;
  return features.flatMap((feature) => {
    if (!Number.isFinite(feature.lon) || !Number.isFinite(feature.lat)) return [];
    const { x, z } = projector.xz(feature.lon, feature.lat);
    const y = groundY(terrain, feature.lon, feature.lat, fallback) + lift;
    return [{ x, y, z, props: feature.props }];
  });
}

export function dongAt(records: DongRecord[], x: number, z: number) {
  return records.find((dong) => dong.rings.some((ring) => pointInRing(x, z, ring))) ?? null;
}

export function createProjector(terrain: TerrainGrid) {
  return makeProjector(terrain.bounds);
}
