import type { MarkerRecord } from "./meshes";
import * as THREE from "three";
import { sampleTerrain, type Projector, type TerrainGrid } from "./project";

// Osan Sports Complex. Two straights and two semicircles form a 400 m oval.
// Model dimensions use metres, then a uniform scale for readability on the map.
export function stadium(terrain: TerrainGrid, project: Projector) {
  const lon = 127.07412366465,
    lat = 37.1573642158621;
  const { x, z } = project.xz(lon, lat);
  const origin = new THREE.Vector3(x, (sampleTerrain(terrain, lon, lat) ?? 0) + 5, z);
  const pos: number[] = [],
    rgb: number[] = [];
  const color = new THREE.Color();
  type Point = [number, number, number];
  function quad(a: Point, b: Point, c: Point, d: Point, paint: number) {
    color.setHex(paint);
    for (const v of [a, b, c, a, c, d]) {
      pos.push(...v);
      rgb.push(color.r, color.g, color.b);
    }
  }
  const cream = 0xfff7cf,
    steel = 0x254664,
    grass = 0x4ba548;
  function box(cx: number, y: number, cz: number, w: number, h: number, d: number, paint: number) {
    const a = cx - w / 2,
      b = cx + w / 2,
      l = cz - d / 2,
      r = cz + d / 2,
      t = y + h;
    quad([a, t, l], [a, t, r], [b, t, r], [b, t, l], paint);
    quad([a, y, r], [b, y, r], [b, t, r], [a, t, r], paint);
    quad([a, y, l], [a, t, l], [b, t, l], [b, y, l], paint);
    quad([a, y, l], [a, y, r], [a, t, r], [a, t, l], paint);
    quad([b, y, r], [b, y, l], [b, t, l], [b, t, r], paint);
  }
  function ring(radius: number, y: number, straight: number): Point[] {
    const points: Point[] = [];
    for (const side of [1, -1])
      for (let i = 0; i <= 32; i++) {
        const a = (i * Math.PI) / 32;
        points.push([side * radius * Math.cos(a), y, side * (straight + radius * Math.sin(a))]);
      }
    return points;
  }
  const half = (400 - 2 * Math.PI * 36.5) / 4;
  function band(inner: number, outer: number, y: number, top: number, paint: number, straight = half) {
    const a = ring(inner, y, straight),
      b = ring(outer, top, straight);
    a.forEach((v, i) => {
      const next = (i + 1) % a.length;
      quad(v, a[next], b[next], b[i], paint);
    });
  }
  band(64, 64, -10, 16, steel);
  band(62, 64, 16, 16, cream);
  for (let i = 0; i < 6; i++) {
    const r = 47 + i * 2.5;
    band(r, r, 1 + i * 2.5, 3.5 + i * 2.5, steel);
    band(r, r + 2.5, 3.5 + i * 2.5, 3.5 + i * 2.5, [0x48abd1, 0x1674ba, 0xf8a033][Math.floor(i / 2)]);
  }
  band(0, 47, 1, 1, grass);
  for (let i = 0; i < 8; i++) {
    const r = 36.5 + i * 1.22;
    band(r, r + 1.05, 1.1, 1.1, 0xd44831);
    band(r + 1.05, r + 1.22, 1.1, 1.1, cream);
  }
  for (let i = 0; i < 10; i++) box(0, 1, -47.25 + 10.5 * i, 68, 0.3, 10.5, i % 2 ? grass : 0x71bf49);
  band(8.6, 9.5, 1.6, 1.6, cream, 0);
  box(0, 1.3, 0, 68, 0.3, 0.85, cream);
  for (const side of [-1, 1]) {
    box(0, 1.3, side * 52.5, 68, 0.3, 0.85, cream);
    box(side * 34, 1.3, 0, 0.85, 0.3, 105, cream);
    box(0, 1.3, side * 36, 40, 0.3, 0.85, cream);
    box(0, 5, side * 52.5, 9, 0.9, 1, cream);
    for (const dx of [-1, 1]) {
      box(dx * 20, 1.3, side * 44.25, 0.8, 0.3, 16.5, cream);
      box(dx * 4, 1.3, side * 52.5, 1, 4, 1, cream);
      const X = dx * 54,
        Z = side * 62;
      box(X, 0, Z, 2, 36, 2, steel);
      box(X, 34, Z, 14, 8, 3, steel);
      for (let i = 0; i < 22; i++)
        box(X + ((i % 11) - 5) * 1.16, 35 + Math.floor(i / 11) * 3, Z + 1.5, 0.95, 2, 1, cream);
    }
    for (let i = -2; i <= 2; i++) {
      const Z = i * 16;
      box(side * 62, 16, Z, 1.5, 9, 1.5, steel);
      box(side * 57, 24, Z, 17, 2, 15.6, cream);
      box(side * 57, 26, Z, 16, 1, 14, 0x48a9c4);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(rgb, 3));
  g.computeVertexNormals();
  const mesh = new THREE.Mesh(
    g,
    new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.84 }),
  );
  mesh.position.copy(origin);
  const record: MarkerRecord = { x, y: origin.y, z, props: {
    id:"osan-stadium", name:"오산종합운동장", kind:"stadium", radius:66, halfDepth:108, primary:1,
  } };
  const pin = { name:"오산종합운동장", point:origin.clone(), kind:"civic" as const };
  mesh.userData.siteId = record.props.id;
  const sync = () => {
    const scale = Number(record.props.layoutScale ?? 1);
    mesh.scale.setScalar(scale);
    mesh.position.set(Number(record.props.drawX ?? x),Number(record.props.drawY ?? origin.y),Number(record.props.drawZ ?? z));
    pin.point.copy(mesh.position);
    pin.point.y += 48*scale;
  };
  sync();
  return { mesh, pin, record, sync };
}
