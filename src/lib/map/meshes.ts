import type { FeatureCollection, Geometry } from "geojson";
import * as THREE from "three";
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

const BUILDING_COLORS: Record<string, [number, number, number]> = {
  apartments: [0.9, 0.7, 0.48],
  commercial: [0.88, 0.5, 0.38],
  retail: [0.9, 0.54, 0.4],
  school: [0.62, 0.76, 0.48],
  kindergarten: [0.68, 0.78, 0.5],
  university: [0.6, 0.74, 0.46],
  industrial: [0.68, 0.58, 0.5],
  warehouse: [0.66, 0.56, 0.48],
  hospital: [0.92, 0.72, 0.66],
  medical: [0.92, 0.72, 0.66],
  religious: [0.74, 0.58, 0.78],
  church: [0.74, 0.58, 0.78],
  civic: [0.78, 0.68, 0.56],
  public: [0.78, 0.68, 0.56],
  office: [0.8, 0.68, 0.58],
  residential: [0.92, 0.76, 0.56],
  house: [0.93, 0.78, 0.58],
};

const LANDUSE_COLORS: Record<string, [number, number, number]> = {
  landuse_park: [0.55, 0.72, 0.46],
  landuse_village_green: [0.62, 0.76, 0.5],
  natural_wood: [0.42, 0.6, 0.38],
  landuse_forest: [0.38, 0.56, 0.36],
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

function addRibbon(
  builder: Builder,
  line: LonLat[],
  width: number,
  lift: number,
  color: [number, number, number],
  projector: Projector,
  terrain: TerrainGrid,
  fallback: number,
) {
  if (line.length < 2) return;
  const half = width / 2;
  const pts = line.map(([lon, lat]) => {
    const { x, z } = projector.xz(lon, lat);
    return { x, z, y: groundY(terrain, lon, lat, fallback) + lift };
  });
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len = Math.hypot(dx, dz);
    if (len < 0.4) continue;
    const nx = (-dz / len) * half;
    const nz = (dx / len) * half;
    const aL: [number, number, number] = [a.x + nx, a.y, a.z + nz];
    const aR: [number, number, number] = [a.x - nx, a.y, a.z - nz];
    const bL: [number, number, number] = [b.x + nx, b.y, b.z + nz];
    const bR: [number, number, number] = [b.x - nx, b.y, b.z - nz];
    builder.addTri(aL, bL, bR, color);
    builder.addTri(aL, bR, aR, color);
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
      colors.push(0.78 + t * 0.08, 0.64 + t * 0.06, 0.46 + t * 0.04);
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
  const water: [number, number, number] = [0.42, 0.66, 0.76];
  const stream: [number, number, number] = [0.38, 0.62, 0.74];
  for (const feature of collection.features) {
    const name = String(feature.properties?.name ?? "");
    if (feature.geometry.type === "Polygon" || feature.geometry.type === "MultiPolygon") {
      for (const poly of asPolys(feature.geometry)) {
        addDrapedPolygon(builder, poly, projector, terrain, 0.7, water, fallback);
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
        addRibbon(builder, part, width, 0.85, stream, projector, terrain, fallback);
      }
    }
  }
  return builder.geometry();
}

export function buildRoads(
  collection: FeatureCollection,
  terrain: TerrainGrid,
  projector: Projector,
) {
  const roads = new Builder();
  const rails = new Builder();
  const fallback = terrain.elevation_stats_m.min;
  const roadColor: [number, number, number] = [0.93, 0.88, 0.78];
  const railColor: [number, number, number] = [0.45, 0.34, 0.28];
  for (const feature of collection.features) {
    const props = feature.properties ?? {};
    const rail = props.st === "rail";
    const width = ROAD_WIDTH[String(props.c ?? "")] ?? (rail ? 4.5 : 4);
    const target = rail ? rails : roads;
    const color = rail ? railColor : roadColor;
    for (const line of asLines(feature.geometry)) {
      for (const part of clipLine(line, terrain.bounds)) {
        addRibbon(target, part, width, rail ? 0.55 : 0.5, color, projector, terrain, fallback);
      }
    }
  }
  return { roads: roads.geometry(), rails: rails.geometry() };
}

export function buildBuildings(
  collection: FeatureCollection,
  terrain: TerrainGrid,
  projector: Projector,
) {
  // Four walls, bevels and a roof typically need about 20 triangles per building.
  const builder = new Builder(collection.features.length * 24);
  const records: BuildingRecord[] = [];
  for (const feature of collection.features) {
    const props = feature.properties ?? {};
    const id = records.length;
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
    const color = BUILDING_COLORS[String(props.c ?? "")] ?? [0.9, 0.78, 0.62];
    const roof: [number, number, number] = [
      Math.min(1, color[0] + 0.04),
      Math.min(1, color[1] + 0.03),
      Math.min(1, color[2] + 0.02),
    ];
    for (const poly of asPolys(feature.geometry)) {
      const outerLon = ringWithoutClose(poly.outer);
      if (outerLon.length < 3) continue;
      const base = footprintBase(terrain, poly.outer, Number.isFinite(ground) ? ground : terrain.elevation_stats_m.min);
      const top = base + (Number.isFinite(height) ? height : 6);
      const outer = orient(projectRing(poly.outer, projector), true);
      const holes = poly.holes.map((hole) => orient(projectRing(hole, projector), false));
      const chamfer = Math.min(1.8, Math.max(0.55, (Number.isFinite(height) ? height : 6) * 0.06));
      const inset = holes.length === 0 ? insetRing(outer, chamfer) : null;
      const wallTop = inset ? top - chamfer : top;

      const addWalls = (ring: XZ[], y0: number, y1: number) => {
        for (let i = 0; i < ring.length; i += 1) {
          const a = ring[i];
          const b = ring[(i + 1) % ring.length];
          builder.addTri([a.x, y0, a.z], [b.x, y0, b.z], [b.x, y1, b.z], color, id);
          builder.addTri([a.x, y0, a.z], [b.x, y1, b.z], [a.x, y1, a.z], color, id);
        }
      };
      addWalls(outer, base, wallTop);
      for (const hole of holes) addWalls(hole, base, top);

      if (inset) {
        for (let i = 0; i < outer.length; i += 1) {
          const a = outer[i];
          const b = outer[(i + 1) % outer.length];
          const ia = inset[i];
          const ib = inset[(i + 1) % inset.length];
          builder.addTri([a.x, wallTop, a.z], [b.x, wallTop, b.z], [ib.x, top, ib.z], color, id);
          builder.addTri([a.x, wallTop, a.z], [ib.x, top, ib.z], [ia.x, top, ia.z], color, id);
        }
      }

      const roofRing = inset ?? outer;
      const faces = triangulate(roofRing, inset ? [] : holes);
      const pts = flatPoints(roofRing, inset ? [] : holes);
      for (const [ia, ib, ic] of faces) {
        const a = pts[ia];
        const b = pts[ib];
        const c = pts[ic];
        if (!a || !b || !c) continue;
        builder.addTri([a.x, top, a.z], [b.x, top, b.z], [c.x, top, c.z], roof, id);
      }
    }
  }
  return {
    geometry: builder.geometry(),
    pick: Uint32Array.from(builder.tri),
    records,
  };
}

export function buildDongs(
  collection: FeatureCollection,
  terrain: TerrainGrid,
  projector: Projector,
) {
  const builder = new Builder();
  const records: DongRecord[] = [];
  const color: [number, number, number] = [0.72, 0.42, 0.32];
  const fallback = terrain.elevation_stats_m.min;
  for (const feature of collection.features) {
    const props = feature.properties ?? {};
    const rings: XZ[][] = [];
    for (const poly of asPolys(feature.geometry)) {
      rings.push(projectRing(poly.outer, projector));
      for (const line of [poly.outer]) {
        for (const part of clipLine(line, expandBounds(terrain.bounds, 0.01))) {
          addRibbon(builder, part, 8, 1.4, color, projector, terrain, fallback);
        }
      }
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
  return { geometry: builder.geometry(), records };
}

function expandBounds(bounds: TerrainGrid["bounds"], pad: number) {
  return {
    west: bounds.west - pad,
    east: bounds.east + pad,
    south: bounds.south - pad,
    north: bounds.north + pad,
  };
}

export function buildFlood(
  cells: number[][],
  terrain: TerrainGrid,
  projector: Projector,
) {
  const builder = new Builder();
  const fallback = terrain.elevation_stats_m.min;
  const dLat = 60 / 111320;
  for (const cell of cells) {
    const [lat, lon, level] = cell;
    const dLon = 60 / (111320 * Math.cos((lat * Math.PI) / 180));
    const color: [number, number, number] = level === 2 ? [0.28, 0.48, 0.7] : [0.45, 0.66, 0.78];
    const ring: Ring = [
      [lon - dLon / 2, lat - dLat / 2],
      [lon + dLon / 2, lat - dLat / 2],
      [lon + dLon / 2, lat + dLat / 2],
      [lon - dLon / 2, lat + dLat / 2],
      [lon - dLon / 2, lat - dLat / 2],
    ];
    addDrapedPolygon(builder, { outer: ring, holes: [] }, projector, terrain, 1.1, color, fallback);
  }
  return builder.geometry();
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
