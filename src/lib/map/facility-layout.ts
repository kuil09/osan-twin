import type { MarkerRecord } from "./meshes";

// Half-extents in facilityGeometry units. Leave room for the protruding
// shop awning, library books, bus stop sign and restaurant chopsticks.
const shapes: Record<string, [number, number, number]> = {
  vet: [19, 1.2, 1.2], grocery: [30, 1.2, 1.2], mart: [34, 1.2, 1.2],
  clinic: [20, 1, .81], pharmacy: [20, 1, .81], restaurant: [19, 1.1, 1],
  library: [29, 1, 1], school: [50, 1, .76], community_center: [32, 1, .76],
  stop: [17, 1.16, .6], home: [31, 1, .76], shop: [21, .92, 1.08], event: [21, 1.2, 1.2],
};
const aliases: Record<string, string> = {
  vets: "vet", groceries: "grocery", marts: "mart",
  clinics: "clinic", pharmacies: "pharmacy", libraries: "library", restaurants: "restaurant",
};
const drift = 10;

export function facilityClearance(record: MarkerRecord) {
  const kind = String(record.props.kind ?? "");
  const [size, w, d] = shapes[aliases[kind] ?? kind] ?? [21, 1.2, 1.2];
  const radius = Number(record.props.radius) || size;
  const measured = Number(record.props.halfDepth);
  return {
    // Front-to-back spacing compensates for the oblique camera.
    width: radius * (measured ? 1 : w) * 1.10, depth: (measured || radius * d) * 1.22,
  };
}
function footprint(record: MarkerRecord) {
  const primary = record.props.primary === 1;
  const address = String(record.props.addr ?? "").split(/[(,]/)[0].replace(/\s/g, "");
  return {
    record, address, primary, x: record.x, z: record.z, scale: 1, budget: drift,
    ...facilityClearance(record),
  };
}
type Footprint = ReturnType<typeof footprint>;

// Layout is deliberately independent of camera and selection. Never move the
// geographic record or remove a tenant from the original picking order.
export function layoutFacilities(records: MarkerRecord[]): void {
  const tiles = records.map(footprint).sort((a, b) => {
    const offset = a.x - b.x || a.z - b.z;
    if (offset) return offset;
    const id = String(a.record.props.id), other = String(b.record.props.id);
    return id === other ? 0 : id < other ? -1 : 1;
  });
  const extent = tiles.reduce((r, t) => Math.max(r, t.width, t.depth), 1);
  const sharedBudget = 26;
  const cell = 2 * (extent + sharedBudget);
  const grid = new Map<string, Footprint[]>();
  const pairs: [Footprint, Footprint][] = [];
  const crowded: [Footprint, Footprint][] = [];
  const groups: Footprint[][] = [];
  const membership = new Map<Footprint, Footprint[]>();
  for (const tile of tiles) {
    const x = Math.floor(tile.x / cell), z = Math.floor(tile.z / cell);
    let group: Footprint[] | undefined;
    for (let i = x - 1; i <= x + 1; i++) {
      for (let j = z - 1; j <= z + 1; j++) {
        const bucket = grid.get(`${i},${j}`);
        if (!bucket) continue;
        for (const other of bucket) {
          const dx = Math.abs(tile.x - other.x), dz = Math.abs(tile.z - other.z);
          if (dx > tile.width + other.width + 2 * sharedBudget || dz > tile.depth + other.depth + 2 * sharedBudget) continue;
          const pair: [Footprint, Footprint] = [other, tile];
          pairs.push(pair);
          if (dx < 14 + 2 * drift && dz < 15 + 2 * drift) crowded.push(pair);
          const sameAddress = tile.address && tile.address === other.address;
          if ((tile.primary || other.primary) && (sameAddress || Math.max(dx,dz)<10)) {
            tile.budget = tile.primary ? 13 : sharedBudget;
            other.budget = other.primary ? 13 : sharedBudget;
          }
          if (!group && Math.max(dx, dz) < (sameAddress ? 15 : 1)) group = membership.get(other);
        }
      }
    }
    if (!group) {
      group = [];
      groups.push(group);
    }
    group.push(tile);
    membership.set(tile, group);
    const key = `${x},${z}`;
    const bucket = grid.get(key) ?? [];
    bucket.push(tile);
    grid.set(key, bucket);
  }

  function move(tile: Footprint, x: number, z: number) {
    const dx = x - tile.record.x, dz = z - tile.record.z;
    const ratio = tile.budget / Math.max(tile.budget, Math.hypot(dx, dz));
    tile.x = tile.record.x + dx * ratio;
    tile.z = tile.record.z + dz * ratio;
  }

  // Seed co-located tenants in balanced rows instead of leaving their
  // relative direction undefined. Independent sites retain their anchors.
  for (const group of groups) {
    if (group.length < 2) continue;
    const cols = Math.ceil(Math.sqrt(group.length)), rows = Math.ceil(group.length / cols);
    const step = Math.min(13, 2 * drift / Math.hypot(cols - 1, rows - 1));
    group.forEach((tile, i) => {
      const row = i % rows, col = Math.floor(i / rows);
      const count = Math.min(rows, group.length - col * rows);
      move(tile, tile.x + (col - (cols - 1) / 2) * step, tile.z + (row - (count - 1) / 2) * step);
    });
  }

  // Give a civic building or a large store and its tenants separate room.
  // The wider displacement allowance applies only to shared address points.
  for (let pass=0;pass<6;pass++) {
    for (const [a,b] of pairs) {
      if (!(a.primary || b.primary)) continue;
      const dx=b.x-a.x, dz=b.z-a.z;
      const overlapX=(a.width+b.width)*.88-Math.abs(dx);
      const overlapZ=(a.depth+b.depth)*.88-Math.abs(dz);
      if (overlapX<=0 || overlapZ<=0) continue;
      const sx=overlapX<overlapZ ? Math.sign(dx || 1)*overlapX : 0;
      const sz=overlapX>=overlapZ ? Math.sign(dz || 1)*overlapZ : 0;
      const fraction=a.budget/(a.budget+b.budget);
      move(a,a.x-sx*fraction,a.z-sz*fraction);
      move(b,b.x+sx*(1-fraction),b.z+sz*(1-fraction));
    }
  }

  // Resolve very close neighbours within the displacement budget before
  // shrinking. At most a few dozen neighbouring pairs per dense block.
  for (let pass = 0; pass < 10; pass++) {
    for (const [a, b] of crowded) {
      const dx = b.x - a.x, dz = b.z - a.z;
      const size = Math.max(membership.get(a)!.length, membership.get(b)!.length);
      const spacing = Math.min(14, 24 / Math.sqrt(size));
      const overlapX = spacing - Math.abs(dx), overlapZ = spacing - Math.abs(dz);
      if (overlapX <= 0 || overlapZ <= 0) continue;
      const sx = overlapX <= overlapZ ? (dx < 0 ? -1 : 1) * overlapX / 2 : 0;
      const sz = overlapX > overlapZ ? (dz < 0 ? -1 : 1) * overlapZ / 2 : 0;
      move(a, a.x - sx, a.z - sz);
      move(b, b.x + sx, b.z + sz);
    }
  }

  // Final analytical bound: separated on either X or Z suffices. Taking
  // the minimum across every neighbour cannot undo an earlier separation.
  for (const [a, b] of pairs) {
    const limit = Math.max(Math.abs(a.x - b.x) / (a.width + b.width), Math.abs(a.z - b.z) / (a.depth + b.depth));
    a.scale = Math.min(a.scale, limit);
    b.scale = Math.min(b.scale, limit);
  }
  for (const tile of tiles) {
    tile.record.props.drawX = tile.x;
    tile.record.props.drawZ = tile.z;
    tile.record.props.layoutScale = tile.scale;
  }
}
