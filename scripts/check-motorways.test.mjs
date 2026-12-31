// node --experimental-strip-types --test scripts/check-motorways.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { sampleTerrain } from "../src/lib/map/project.ts";
import cameras from "../src/lib/map/traffic-cameras.json" with {type:"json"};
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

const { buildBuildings, buildRoads, createProjector } = await import("../src/lib/map/meshes.ts");
const read = name => JSON.parse(readFileSync(new URL("../data/" + name, import.meta.url), "utf8"));
const terrain = read("terrain.json");
const network = read("roads.geojson");
const project = createProjector(terrain);
const { bounds, cols, rows, values_dm } = terrain;
const nw = project.xz(bounds.west, bounds.north), se = project.xz(bounds.east, bounds.south);
const names = ["경부고속도로", "수도권제2순환고속도로"];
const endpoints = f => [f.geometry.coordinates[0], f.geometry.coordinates.at(-1)];
const main = road => network.features.filter(f => f.properties.n === road && !f.properties.link);

test("서오산JC를 포함한 모든 CCTV와 8동 경계가 지형 안에 있고 기존 높이와 원점은 유지된다", () => {
  const check = ([x,y]) => assert.ok(Number.isFinite(sampleTerrain(terrain,x,y)), "지형 밖 좌표 "+x+","+y);
  for (const {lon,lat} of cameras.items) check([lon,lat]);
  const visit = c => typeof c[0] === "number" ? check(c) : c.forEach(visit);
  for (const f of read("dong_stats.json").features) visit(f.geometry.coordinates);
  const west = read("facilities.geojson").features.filter(f=>f.geometry.coordinates[0]<127.004722);
  assert.ok(west.length >= 5);
  for (const f of west) check(f.geometry.coordinates);
  assert.ok(Math.abs(project.lon0-127.064861)<1e-9);
  const old = values_dm.filter((_,i)=>i%cols>=cols-217);
  assert.equal(createHash("sha256").update(JSON.stringify(old)).digest("hex"),
    "18c458772290710a46662e8941341a995ad0af72a8f1412fed2265055315ec6a");
});

test("서오산 분기점 양방향 본선과 연결로가 기존 서쪽 지도 경계에서 끊기지 않는다", () => {
  const west = network.features.filter(f=>f.properties.west);
  assert.equal(new Set(west.filter(f=>f.properties.c!=="motorway").map(f=>f.properties.osm)).size,19);
  const degree = new Map();
  for (const f of network.features) for (const p of endpoints(f)) {
    degree.set(String(p), (degree.get(String(p)) ?? 0)+1);
  }
  for (const f of west) {
    for (const p of endpoints(f)) {
      assert.notEqual(p[0],127.004722);
      if (f.properties.link && p[0]!==bounds.west) assert.ok(degree.get(String(p))>1, String(p));
    }
  }
  for (const p of [[127.00547,37.18115],[127.00565,37.17486],[127.00552,37.1841],[127.00661,37.1727]]) {
    assert.ok(degree.get(String(p))>1 && west.some(f=>endpoints(f).some(q=>String(q)===String(p))));
  }
  const hw = [...main("오산화성고속도로"),...main("평택화성고속도로")];
  checkRuns(hw.map(endpoints),1,bounds.south,37.1926915);
  for (const f of hw) for(const p of endpoints(f)) if(p[1]!==bounds.south) {
    assert.ok(degree.get(String(p))>1, String(p));
  }
});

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

// Vertical intersections with actual baked triangles. Restrict the scan to
// the junction and toll canopies instead of raycasting the entire city.
function localTriangles(geometry, centre, radius) {
  const p = geometry.attributes.position.array, faces = [];
  for (let i = 0; i < p.length; i += 9) {
    if (Math.max(p[i],p[i+3],p[i+6]) < centre.x-radius || Math.min(p[i],p[i+3],p[i+6]) > centre.x+radius ||
        Math.max(p[i+2],p[i+5],p[i+8]) < centre.z-radius || Math.min(p[i+2],p[i+5],p[i+8]) > centre.z+radius) continue;
    faces.push(i);
  }
  return (x,z) => {
    const hits = [];
    for (const i of faces) {
      const dx=x-p[i], dz=z-p[i+2];
      const ux=p[i+3]-p[i], uz=p[i+5]-p[i+2], vx=p[i+6]-p[i], vz=p[i+8]-p[i+2];
      const det=ux*vz-uz*vx;
      if (Math.abs(det)<1e-7) continue;
      const u=(dx*vz-dz*vx)/det, v=(ux*dz-uz*dx)/det;
      if (u >= -1e-6 && v >= -1e-6 && u+v <= 1.000001)
        hits.push(p[i+1]*(1-u-v)+p[i+4]*u+p[i+7]*v);
    }
    return hits.sort((a,b)=>a-b);
  };
}

test("오산IC 원동로 연결부가 고가 아래로 이어지고 평행 차도 네 줄의 연석이 분리된다", t => {
  const { roads, rails, traffic } = buildRoads(network, terrain, project);
  t.after(() => { traffic.dispose(); roads.dispose(); rails.dispose(); });
  const ic=project.xz(127.07816389,37.14331667);
  const roadAt=localTriangles(roads,ic,120);
  const at=(dx,north)=>roadAt(ic.x+dx,ic.z-north);
  for (const dx of [-2.6,4.33,11.21,19.17]) assert.equal(at(dx,-32).length,1, "차도 중심 " + dx);
  for (const dx of [.85,7.77,15.19]) assert.equal(at(dx,-32).length,0, "차도 사이 " + dx);
  for (const dx of [4.33,11.21]) for (const north of [-36,-27]) {
    const levels=at(dx,north);
    assert.equal(levels.length,2);
    assert.ok(levels[1]-levels[0]>4,"원동로 상부 통과 공간");
  }
  const joins = [[127.07754,37.14305],[127.07781,37.14296]];
  const approaches = network.features.filter(f=>endpoints(f).some(p=>joins.some(q=>String(p)===String(q))));
  assert.equal(approaches.length,6);
  for (const f of approaches) {
    const points=f.geometry.coordinates.map(p=>project.xz(...p));
    for (let i=1;i<points.length;i++) {
      const a=points[i-1],b=points[i],len=Math.hypot(a.x-b.x,a.z-b.z);
      for (let d=.5; d<len; d++) {
        const x=a.x+(b.x-a.x)*d/len, z=a.z+(b.z-a.z)*d/len;
        if (Math.hypot(x-ic.x,z-ic.z)<90) assert.ok(roadAt(x,z).some(y=>y>surface(x,z)+1));
      }
    }
  }
});

test("두 요금소 지붕은 차로를 막는 벽 없이 도로 위에 남는다", t => {
  const { roads, rails, traffic } = buildRoads(network, terrain, project);
  const {geometry, pick, records} = buildBuildings(read("buildings.geojson"),terrain,project);
  t.after(()=>{ geometry.dispose(); traffic.dispose(); roads.dispose(); rails.dispose(); });
  const pos=geometry.attributes.position;
  for (let i=0;i<pick.length;i++) {
    if (records[pick[i]].c!=="roof") continue;
    for (let j=0;j<3;j++) {
      const a=i*3+j,b=i*3+(j+1)%3;
      if (Math.abs(pos.getY(a)-pos.getY(b))>1)
        assert.ok(Math.hypot(pos.getX(a)-pos.getX(b),pos.getZ(a)-pos.getZ(b))<1,"지붕 아래 긴 외벽");
    }
  }
  for (const [lon,lat,ways] of [[127.0807,37.1431,[835287180,1110934351]],[127.01,37.1888,[188045932,188045936]]]) {
    const centre=project.xz(lon,lat);
    const roofAt=localTriangles(geometry,centre,65),roadAt=localTriangles(roads,centre,65);
    for (const id of ways) {
      let samples=0,min=Infinity;
      for (const f of network.features.filter(f=>f.properties.osm===id)) {
        const points=f.geometry.coordinates.map(p=>project.xz(...p));
        for (let i=1;i<points.length;i++) {
          const a=points[i-1],b=points[i],len=Math.hypot(a.x-b.x,a.z-b.z);
          for (let d=.5; d<len; d++) {
            const x=a.x+(b.x-a.x)*d/len,z=a.z+(b.z-a.z)*d/len;
            if (Math.hypot(x-centre.x,z-centre.z)>60) continue;
            const roof=roofAt(x,z)[0];
            if (roof==null) continue;
            const deck=roadAt(x,z).at(-1);
            assert.ok(Number.isFinite(deck));
            min=Math.min(min,roof-deck);
            samples++;
          }
        }
      }
      t.diagnostic(id+" 지붕 아래 "+samples+"개 표본, 최소 모형 간격 "+min.toFixed(2)+"m");
      assert.ok(samples>8 && min>3);
    }
  }
});
