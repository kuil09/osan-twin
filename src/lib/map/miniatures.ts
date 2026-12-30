import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";

const cream = 0xfff1d5;
const glass = 0x365471;

// Bake the clay pieces into one indexed geometry so every miniature keeps
// one instance ID (including when a wheel, window or inset badge is hit).
function model() {
  const positions: number[] = [],
    normals: number[] = [],
    colors: number[] = [],
    indices: number[] = [];
  function add(part: THREE.BufferGeometry, paint: number, x = 0, y = 0, z = 0) {
    const base = positions.length / 3;
    const tint = new THREE.Color(paint);
    const { position, normal } = part.attributes;
    for (let i = 0; i < position.count; i++) {
      positions.push(x + position.getX(i), y + position.getY(i), z + position.getZ(i));
      normals.push(normal.getX(i), normal.getY(i), normal.getZ(i));
      colors.push(tint.r, tint.g, tint.b);
    }
    const count = part.index?.count ?? position.count;
    for (let i = 0; i < count; i++) indices.push(base + (part.index?.getX(i) ?? i));
  }
  function finish() {
    const geo = new THREE.BufferGeometry();
    geo.setIndex(indices);
    geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    return geo;
  }
  return { add, finish };
}

export function busGeometry(paint: number, mobile: boolean) {
  const { add, finish } = model();
  add(new RoundedBoxGeometry(30, 14, 17, 1, 3), paint);
  add(new RoundedBoxGeometry(28, 2.5, 15, 1, 1.2), cream, 0, 6.8);
  add(new RoundedBoxGeometry(9, 1.3, 8, 1, 0.6), 0xe4ba90, -2, 8.1);
  add(new RoundedBoxGeometry(1.2, 6, 12, 1, 0.6), glass, 14.7, 1.4);
  for (const side of [-1, 1]) {
    for (const x of [-9, -3, 3, 9]) {
      add(new RoundedBoxGeometry(5.3, 5.8, 1, 1, 0.5), glass, x, 1.6, side * 8.3);
    }
    add(new THREE.BoxGeometry(26, 1, 0.5), cream, 0, -2.4, side * 8.5);
    for (const x of [-9, 9]) {
      add(new THREE.CylinderGeometry(3.3, 3.3, 2.4, 10).rotateX(Math.PI / 2), 0x423646, x, -6.2, side * 7.9);
      add(new THREE.CylinderGeometry(1.55, 1.55, 0.6, 8).rotateX(Math.PI / 2), cream, x, -6.2, side * 9.1);
    }
    add(new THREE.SphereGeometry(1.35, 8, 5), 0xffdf86, 14.7, -3.4, side * 5);
  }
  const size = mobile ? 44 / 30 : 1;
  return finish().scale(size, size, size);
}

export function pinGeometry(paint: number, mobile: boolean, kind: string) {
  const { add, finish } = model();
  const sides = mobile ? 8 : 12;
  // A tapered base lands on the coordinate, with a rolled rim and enamel inset.
  const profile = [
    [0, -1],
    [0.28, -0.84],
    [0.91, -0.24],
    [1, 0.04],
    [0.94, 0.35],
    [0.76, 0.52],
    [0, 0.52],
  ];
  add(
    new THREE.LatheGeometry(
      profile.map(([x, y]) => new THREE.Vector2(x, y)),
      sides,
    ),
    paint,
  );
  add(new THREE.CylinderGeometry(0.68, 0.73, 0.13, sides), cream, 0, 0.55);
  if (kind === "gauge") {
    add(new THREE.CylinderGeometry(0.44, 0.48, 1.32, 16), 0x66cadd, 0, 1.22);
    for (let i = 0; i < 4; i++) {
      add(new THREE.CylinderGeometry(0.48, 0.48, 0.085, 16), i === 3 ? 0xfa7952 : cream, 0, 0.85 + i * 0.3);
    }
    add(new THREE.SphereGeometry(0.52, 12, 6).scale(1, 0.5, 1), paint, 0, 1.88);
  } else if (kind === "clinics" || kind === "pharmacies") {
    add(new THREE.BoxGeometry(0.98, 0.15, 0.34), paint, 0, 0.67);
    add(new THREE.BoxGeometry(0.34, 0.16, 0.98), paint, 0, 0.67);
  } else if (kind === "libraries") {
    for (const side of [-1, 1]) {
      add(new THREE.BoxGeometry(0.44, 0.13, 0.71).rotateZ(side * 0.2), paint, side * 0.24, 0.7);
    }
  } else if (kind === "accident") {
    add(new THREE.BoxGeometry(0.22, 0.15, 0.53), paint, 0, 0.69, -0.18);
    add(new THREE.CylinderGeometry(0.13, 0.13, 0.15, 8), paint, 0, 0.69, 0.32);
  } else {
    add(new THREE.CylinderGeometry(0.34, 0.41, 0.14, sides), paint, 0, 0.67);
  }
  return finish();
}
