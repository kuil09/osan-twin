export type TerrainGrid = {
  rows: number;
  cols: number;
  bounds: { west: number; south: number; east: number; north: number; originLon?: number };
  values_dm: number[];
  elevation_stats_m: { min: number; max: number };
};

export type LonLat = [number, number];
export type XZ = { x: number; z: number };

export function makeProjector(bounds: TerrainGrid["bounds"]) {
  const lon0 = bounds.originLon ?? (bounds.west + bounds.east) / 2;
  const lat0 = (bounds.south + bounds.north) / 2;
  const mPerDegLon = 111320 * Math.cos((lat0 * Math.PI) / 180);
  const mPerDegLat = 110540;
  return {
    lon0,
    lat0,
    xz(lon: number, lat: number): XZ {
      return { x: (lon - lon0) * mPerDegLon, z: -(lat - lat0) * mPerDegLat };
    },
    lonLat(x: number, z: number): LonLat {
      return [lon0 + x / mPerDegLon, lat0 - z / mPerDegLat];
    },
  };
}

export type Projector = ReturnType<typeof makeProjector>;

/** Copernicus DEM grid, row 0 at the north edge. Returns metres, or null outside the grid. */
export function sampleTerrain(terrain: TerrainGrid, lon: number, lat: number): number | null {
  const { bounds, rows, cols, values_dm } = terrain;
  const u = (lon - bounds.west) / (bounds.east - bounds.west);
  const v = (bounds.north - lat) / (bounds.north - bounds.south);
  if (u < 0 || u > 1 || v < 0 || v > 1) return null;
  const c = u * (cols - 1);
  const r = v * (rows - 1);
  const c0 = Math.max(0, Math.min(cols - 2, Math.floor(c)));
  const r0 = Math.max(0, Math.min(rows - 2, Math.floor(r)));
  const fc = c - c0;
  const fr = r - r0;
  const elev = (rr: number, cc: number) => values_dm[rr * cols + cc] / 10;
  return (
    (elev(r0, c0) * (1 - fc) + elev(r0, c0 + 1) * fc) * (1 - fr) +
    (elev(r0 + 1, c0) * (1 - fc) + elev(r0 + 1, c0 + 1) * fc) * fr
  );
}

/* Use within the grid. Outside samples clamp to the edge for road shoulders. */
export function makeTerrainSurface(terrain: TerrainGrid, projector: Projector) {
  // Match the actual terrain triangles (a,d,b and b,d,e), not the
  // bilinear heightfield, which can differ by metres on a saddle.
  const { bounds, cols, rows, values_dm } = terrain;
  const origin = projector.xz(bounds.west, bounds.north);
  const corner = projector.xz(bounds.east, bounds.south);
  return function surface(x: number, z: number) {
    const u = Math.min(cols - 1, Math.max(0, (x - origin.x) * (cols - 1) / (corner.x - origin.x)));
    const v = Math.min(rows - 1, Math.max(0, (z - origin.z) * (rows - 1) / (corner.z - origin.z)));
    const c = Math.min(Math.floor(u), cols - 2), r = Math.min(Math.floor(v), rows - 2);
    const i = r * cols + c, fx = u - c, fz = v - r;
    return (fx + fz <= 1
      ? values_dm[i] * (1 - fx - fz) + values_dm[i + 1] * fx + values_dm[i + cols] * fz
      : values_dm[i + cols + 1] * (fx + fz - 1) + values_dm[i + 1] * (1 - fz) + values_dm[i + cols] * (1 - fx)) / 10;
  };
}

export function ringWithoutClose(ring: LonLat[]): LonLat[] {
  if (ring.length < 2) return ring;
  const first = ring[0];
  const last = ring[ring.length - 1];
  if (first[0] === last[0] && first[1] === last[1]) return ring.slice(0, -1);
  return ring;
}

export function signedArea(points: XZ[]) {
  let area = 0;
  for (let i = 0; i < points.length; i += 1) {
    const a = points[i];
    const b = points[(i + 1) % points.length];
    area += a.x * b.z - b.x * a.z;
  }
  return area / 2;
}

export function pointInRing(x: number, z: number, ring: XZ[]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i, i += 1) {
    const a = ring[i];
    const b = ring[j];
    const crosses = a.z > z !== b.z > z && x < ((b.x - a.x) * (z - a.z)) / (b.z - a.z || 1e-12) + a.x;
    if (crosses) inside = !inside;
  }
  return inside;
}

/** Clip a lon/lat segment to the terrain rectangle. */
export function clipSegment(
  a: LonLat,
  b: LonLat,
  bounds: TerrainGrid["bounds"],
): [LonLat, LonLat] | null {
  const { west, east, south, north } = bounds;
  let t0 = 0;
  let t1 = 1;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  const edges: Array<[number, number]> = [
    [-dx, a[0] - west],
    [dx, east - a[0]],
    [-dy, a[1] - south],
    [dy, north - a[1]],
  ];
  for (const [p, q] of edges) {
    if (p === 0) {
      if (q < 0) return null;
      continue;
    }
    const t = q / p;
    if (p < 0) {
      if (t > t1) return null;
      if (t > t0) t0 = t;
    } else {
      if (t < t0) return null;
      if (t < t1) t1 = t;
    }
  }
  return [
    [a[0] + dx * t0, a[1] + dy * t0],
    [a[0] + dx * t1, a[1] + dy * t1],
  ];
}

export function clipLine(coords: LonLat[], bounds: TerrainGrid["bounds"]): LonLat[][] {
  const parts: LonLat[][] = [];
  let current: LonLat[] = [];
  for (let i = 0; i < coords.length - 1; i += 1) {
    const clipped = clipSegment(coords[i], coords[i + 1], bounds);
    if (!clipped) {
      if (current.length > 1) parts.push(current);
      current = [];
      continue;
    }
    const [start, end] = clipped;
    if (!current.length) current.push(start);
    else {
      const prev = current[current.length - 1];
      if (Math.hypot(prev[0] - start[0], prev[1] - start[1]) > 1e-9) {
        if (current.length > 1) parts.push(current);
        current = [start];
      }
    }
    current.push(end);
  }
  if (current.length > 1) parts.push(current);
  return parts;
}
