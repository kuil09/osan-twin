import * as THREE from "three";

// Unindexed building vertices, including clay paint, contact shade and window UVs.
type Vertex = number[];
export type BuildingSpan = { start: number; end: number; saved?: Float32Array };
type Edge = [axis: number, limit: number, direction: number];

function split(poly: Vertex[], [axis, limit, direction]: Edge) {
  const inside: Vertex[] = [], outside: Vertex[] = [];
  let a = poly[poly.length - 1];
  for (const b of poly) {
    const da = direction * (a[axis] - limit), db = direction * (b[axis] - limit);
    if (da * db < 0) {
      const t = da / (da - db);
      const cut = a.map((v, i) => v + t * (b[i] - v));
      cut[axis] = limit;
      inside.push(cut);
      outside.push(cut);
    }
    if (db >= 0) inside.push(b);
    if (db <= 0) outside.push(b);
    a = b;
  }
  return { inside, outside };
}

// Subtract the shop plinth from the plan. Keep every piece outside it, even
// around corners. Seal the new wall along the *discarded* roof boundary.
function subtract(poly: Vertex[], box: THREE.Box3, ground: number, wall: number[]) {
  const edges: Edge[] = [[0,box.min.x,1],[0,box.max.x,-1],[2,box.min.z,1],[2,box.max.z,-1]];
  let core = poly;
  const kept: Vertex[][] = [];
  for (const edge of edges) {
    const { inside, outside } = split(core, edge);
    if (inside.length < 3 || inside.every(v => v[edge[0]] === edge[1])) return [poly];
    if (outside.length >= 3) kept.push(outside);
    core = inside;
  }
  // A roof or a bevel projects to a surface. Vertical facades do not.
  if (Math.abs(poly[0][4]) > 1e-6) {
    for (const [axis, limit, direction] of edges) {
      const points = core.filter(v => v[axis] === limit);
      if (points.length !== 2) continue;
      let [a, b] = points;
      const other = 2 - axis;
      if ((b[other] - a[other]) * direction * (axis === 0 ? 1 : -1) < 0) [a,b] = [b,a];
      const point = (v: Vertex, bottom: boolean) => [
        v[0], bottom ? ground : v[1], v[2], axis === 0 ? direction : 0, 0, axis === 2 ? direction : 0,
        wall[0] * (bottom ? .69 : 1), wall[1] * (bottom ? .63 : 1), wall[2] * (bottom ? .60 : 1), 0, 0,
      ];
      kept.push([point(a,true),point(a,false),point(b,false),point(b,true)]);
    }
  }
  return kept;
}

// Rebuild only the small set of real intersections. All retained faces share
// one batch and material. The original stock geometry stays restorable.
export function storeCutaway<T extends BuildingSpan>(source: THREE.BufferGeometry, pick: Uint32Array) {
  const mesh = new THREE.Mesh<THREE.BufferGeometry, THREE.Material | THREE.Material[]>(
    new THREE.BufferGeometry(), [],
  );
  mesh.visible = false;
  let previous = "";
  const clipped = new Set<T>();
  function update(candidates: Map<T, THREE.Box3[]>) {
    let signature = "";
    for (const [span, boxes] of candidates) {
      signature += span.start + ":" + boxes.map(b => [...b.min.toArray(), ...b.max.toArray()].join(",")).join("/") + ";";
    }
    if (signature === previous) return clipped;
    previous = signature;
    clipped.clear();
    const {position, normal, color, uv} = source.attributes;
    const faces: number[] = [], positions: number[] = [], normals: number[] = [], colors: number[] = [], uvs: number[] = [];
    const tri = new THREE.Triangle();
    for (const [span, boxes] of candidates) {
      const p = span.saved ?? position.array.subarray(span.start, span.end);
      const hits = boxes.filter(box => {
        for (let j = 0; j < p.length; j += 9) {
          tri.a.fromArray(p,j); tri.b.fromArray(p,j+3); tri.c.fromArray(p,j+6);
          if (box.intersectsTriangle(tri)) return true;
        }
        return false;
      });
      if (!hits.length) continue;
      clipped.add(span);
      let ground = Infinity;
      for (let j = 1; j < p.length; j += 3) ground = Math.min(ground,p[j]);
      const wall = Array.from(color.array.subarray(span.start+6,span.start+9));
      for (let j = 0; j < p.length; j += 9) {
        let parts = [[0,3,6].map(offset => {
          const k = j+offset, i = (span.start+k)/3;
          return [p[k],p[k+1],p[k+2],normal.getX(i),normal.getY(i),normal.getZ(i),
            color.getX(i),color.getY(i),color.getZ(i),uv.getX(i),uv.getY(i)];
        })];
        for (const box of hits) parts = parts.flatMap(poly => subtract(poly,box,ground,wall));
        for (const poly of parts) for (let t = 2; t < poly.length; t++) {
          faces.push(pick[(span.start+j)/9]);
          for (const v of [poly[0],poly[t-1],poly[t]]) {
            positions.push(v[0],v[1],v[2]);
            normals.push(v[3],v[4],v[5]);
            colors.push(v[6],v[7],v[8]);
            uvs.push(v[9],v[10]);
          }
        }
      }
    }
    mesh.geometry.dispose();
    mesh.geometry = new THREE.BufferGeometry();
    mesh.geometry.setAttribute("position",new THREE.Float32BufferAttribute(positions,3));
    mesh.geometry.setAttribute("normal",new THREE.Float32BufferAttribute(normals,3));
    mesh.geometry.setAttribute("color",new THREE.Float32BufferAttribute(colors,3));
    mesh.geometry.setAttribute("uv",new THREE.Float32BufferAttribute(uvs,2));
    mesh.userData.buildingPick = Uint32Array.from(faces);
    mesh.visible = faces.length > 0;
    return clipped;
  }
  return {mesh,update};
}
