// node --experimental-strip-types --test scripts/check-motorways.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (!context.parentURL?.startsWith(src.href) ||
        !(specifier.startsWith("@/") || specifier.startsWith("."))) return next(specifier, context);
    const url = specifier.startsWith("@/") ? new URL(specifier.slice(2), src) : new URL(specifier, context.parentURL);
    return next(url.href + ".ts", context);
  },
});

const { buildRoads, createProjector } = await import("../src/lib/map/meshes.ts");
const read = name => JSON.parse(readFileSync(new URL("../data/" + name, import.meta.url), "utf8"));
const terrain = read("terrain.json");
const network = read("roads.geojson");
const project = createProjector(terrain);
const { bounds, cols, rows, values_dm } = terrain;
const nw = project.xz(bounds.west, bounds.north), se = project.xz(bounds.east, bounds.south);
const names = ["경부고속도로", "수도권제2순환고속도로"];
const endpoints = f => [f.geometry.coordinates[0], f.geometry.coordinates.at(-1)];
const main = road => network.features.filter(f => f.properties.n === road && !f.properties.link);

// Check connected components, not just min/max extent. A missing link, loop,
// branch or accidental connection between carriageways must fail the audit.
function checkRuns(edges, axis, low, high) {
  const graph = new Map();
  for (const [a, b] of edges) {
    for (const [from, to] of [[a, b], [b, a]]) {
      const node = graph.get(String(from)) ?? { point: from, next: [] };
      node.next.push(String(to));
      graph.set(String(from), node);
    }
  }
  const seen = new Set();
  let runs = 0;
  for (const start of graph.keys()) {
    if (seen.has(start)) continue;
    runs++;
    const todo = [start], ends = [];
    while (todo.length) {
      const id = todo.pop();
      if (seen.has(id)) continue;
      seen.add(id);
      const { point, next } = graph.get(id);
      if (next.length === 1) ends.push(point[axis]);
      else assert.equal(next.length, 2, "분기 또는 중복 " + id);
      todo.push(...next);
    }
    assert.equal(ends.length, 2);
    assert.ok(Math.abs(Math.min(...ends) - low) < .002 && Math.abs(Math.max(...ends) - high) < .002,
      "지형 경계에 닿지 않은 본선 " + ends);
  }
  assert.equal(runs, 2);
}

test("경부·제2순환 양방향 원본이 지형 경계까지 이어지고 오산IC와 졸음쉼터가 연결된다", () => {
  for (const road of names) {
    const lines = main(road);
    assert.ok(lines.every(f => Number.isInteger(f.properties.osm)));
    const edges = lines.map(f => endpoints(f).map(p => {
      const { x, z } = project.xz(...p);
      return [x, z];
    }));
    if (road === names[0]) checkRuns(edges, 1, nw.z, se.z);
    else checkRuns(edges, 0, nw.x, se.x);
  }
  const ends = new Map();
  for (const f of network.features) for (const p of endpoints(f)) {
    ends.set(String(p), (ends.get(String(p)) ?? 0) + 1);
  }
  const links = network.features.filter(f => f.properties.link &&
    endpoints(f).some(([x, y]) => 127.075 < x && x < 127.09 && 37.13 < y && y < 37.16));
  const contacts = new Set(main(names[0]).flatMap(endpoints).map(String));
  const shared = links.flatMap(endpoints).map(String).filter(p => contacts.has(p));
  assert.equal(new Set(shared).size, 8, "오산IC와 양방향 쉼터의 합·분류 지점");
  for (const f of links) for (const p of endpoints(f)) {
    assert.ok(ends.get(String(p)) >= 2, "접속이 끊긴 연결로 " + f.properties.osm);
  }
});

// Match the two actual terrain triangles in each DEM cell.
function surface(x, z) {
  const u = (x - nw.x) / (se.x - nw.x) * (cols - 1);
  const v = (z - nw.z) / (se.z - nw.z) * (rows - 1);
  const c = Math.max(0, Math.min(cols - 2, Math.floor(u)));
  const r = Math.max(0, Math.min(rows - 2, Math.floor(v)));
  const dx = u - c, dz = v - r;
  const i = r * cols + c;
  return (dx + dz <= 1
    ? values_dm[i] * (1 - dx - dz) + values_dm[i + 1] * dx + values_dm[i + cols] * dz
    : values_dm[i + cols + 1] * (dx + dz - 1) + values_dm[i + 1] * (1 - dz) + values_dm[i + cols] * (1 - dx)) / 10;
}

test("실제 도로 표면과 실측 색선의 양방향 두 경로가 지형 위에서 끝까지 이어진다", t => {
  const { roads, rails, traffic } = buildRoads(network, terrain, project);
  t.after(() => { traffic.dispose(); roads.dispose(); rails.dispose(); });
  const geometry = traffic.mesh.geometry, pos = geometry.getAttribute("position");
  const deck = roads.getAttribute("position");
  const levels = new Set();
  // The inner road edge is 8% of the half-width. Index its vertices in 1m cells.
  for (let i = 0; i < deck.count; i++) {
    levels.add([deck.getX(i), deck.getY(i), deck.getZ(i)].map(Math.round).join());
  }
  const runs = [];
  for (const road of names) {
    traffic.update({ roads: [{ road, speed: 73 }], fetchedAt: new Date().toISOString(), stale: false, unavailable: false });
    const center = (a, b) => {
      const i = geometry.index.getX(a), j = geometry.index.getX(b);
      return ["getX", "getY", "getZ"].map(get => (pos[get](i) + pos[get](j)) / 2);
    };
    const edges = [];
    let clearance = Infinity;
    for (let i = 0; i < geometry.drawRange.count; i += 6) {
      const a = center(i, i + 5), b = center(i + 1, i + 2);
      edges.push([a, b]);
      for (const [x, y, z] of [a, b]) {
        let matched = false;
        for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
          if (levels.has([Math.round(x) + dx, Math.round(y - .35), Math.round(z) + dz].join())) matched = true;
        }
        assert.ok(matched, road + " 도로면과 높이가 다른 색선 " + [x, y, z]);
      }
      for (let step = 0; step <= 10; step++) {
        const [x, y, z] = a.map((v, k) => v + (b[k] - v) * step / 10);
        clearance = Math.min(clearance, y - .35 - surface(x, z));
      }
    }
    t.diagnostic(road + " " + edges.length + "개 색선 구간, 최소 지면 간격 " + clearance.toFixed(2) + "m");
    assert.ok(clearance > 0);
    if (road === names[0]) checkRuns(edges, 2, nw.z, se.z);
    else checkRuns(edges, 0, nw.x, se.x);
    runs.push(edges);
  }
  // At Dongtan JC the ring road passes over both Gyeongbu carriageways.
  const gaps = [];
  for (const [a, b] of runs[0]) for (const [c, d] of runs[1]) {
    const dx = b[0] - a[0], dz = b[2] - a[2], ex = d[0] - c[0], ez = d[2] - c[2];
    const det = dx * ez - dz * ex;
    if (!det) continue;
    const u = ((c[0] - a[0]) * ez - (c[2] - a[2]) * ex) / det;
    const v = ((c[0] - a[0]) * dz - (c[2] - a[2]) * dx) / det;
    if (u >= 0 && u < 1 && v >= 0 && v < 1) gaps.push(c[1] + (d[1] - c[1]) * v - a[1] - (b[1] - a[1]) * u);
  }
  t.diagnostic("동탄분기점 교차부 높이 차 " + gaps.map(v => v.toFixed(2)).join(", ") + "m");
  assert.equal(gaps.length, 4);
  assert.ok(gaps.every(v => v > 1));
});
