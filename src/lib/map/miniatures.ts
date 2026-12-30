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

// The six silhouettes and colours follow the original clay artwork. Local
// coordinates are ground anchored (+Y up, +Z facade) for map instancing.
export function facilityGeometry(kind: string, mobile: boolean) {
  const { add, finish } = model();
  const sides = mobile ? 8 : 12;
  const wheat = 0xffdc98, blue = 0x257eb6, coral = 0xec663e, gold = 0xffb624;
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: number,
    radius = 0, tilt = 0) => {
    const shape = radius ? new RoundedBoxGeometry(w, h, d, 1, radius) : new THREE.BoxGeometry(w, h, d);
    add(shape.rotateZ(tilt), color, x, y, z);
  };
  const bead = (x: number, y: number, z: number, w: number, h: number, d: number, color: number) =>
    add(new THREE.SphereGeometry(.5, sides, mobile ? 4 : 6).scale(w, h, d), color, x, y, z);
  const disc = (x: number, y: number, z: number, r: number, depth: number, paint: number) =>
    add(new THREE.CylinderGeometry(r, r * 1.05, depth, sides).rotateX(Math.PI / 2), paint, x, y, z);
  const signs = [-1, 1];

  if (kind === "stop") {
    box(-.18, .75, -.36, 1.29, 1.4, .12, glass, .057);
    for (const x of [-.82, .46]) box(x, .69, 0, .25, 1.38, .88, blue, .12);
    box(-.18, 1.4, 0, 1.63, .42, 1.13, wheat, .2);
    box(-.18, .61, -.16, 1.04, .34, .2, 0xb96f39, .09);
    box(-.18, .4, .075, 1.04, .16, .57, gold, .078);
    for (const x of [-.53, .17]) box(x, .2, .1, .11, .4, .12, 0xb96f39);
    add(new THREE.CylinderGeometry(.056, .077, .98, sides), blue, .84, .49, .35);
    disc(.84, 1.03, .35, .29, .144, blue);
    box(.84, 1.03, .44, .37, .22, .068, cream, .034);
    for (const dx of [-.1, 0, .1]) box(.84 + dx, 1.06, .479, .065, .064, .025, glass);
    for (const x of [.73, .95]) disc(x, .92, .47, .045, .03, gold);
    return finish();
  }

  if (kind === "event") {
    add(new THREE.CylinderGeometry(.78, .91, .86, sides * 2), gold, 0, .43);
    for (let i = 0; i < 12; i++) {
      const angle = (i - .5) * Math.PI / 6;
      const paint = i % 2 ? wheat : coral;
      add(new THREE.CylinderGeometry(.115, .975, .6, 2, 1, true, angle, Math.PI / 6), paint, 0, 1.15);
      bead(.9 * Math.sin(angle + Math.PI / 12), .85, .9 * Math.cos(angle + Math.PI / 12),
        .5, .25, .32, paint);
    }
    box(0, .3, .848, .43, .6, .158, blue, .078);
    for (const side of signs) bead(side * .523, .43, .66, .27, .34, .18, blue);
    box(0, 1.5, 0, .075, .33, .075, gold);
    box(.175, 1.605, 0, .32, .157, .068, blue, .03);
    bead(0, 1.71, 0, .16, .16, .16, coral);
    return finish();
  }

  if (kind === "shop") {
    box(0, .64, 0, 1.64, 1.28, 1.24, wheat, .13);
    box(0, 1.28, 0, 1.72, .19, 1.29, cream, .09);
    box(0, 1.376, 0, 1.42, .04, .97, wheat);
    add(new THREE.CylinderGeometry(.145, .16, .39, sides), cream, .45, 1.46, -.21);
    add(new THREE.CylinderGeometry(.09, .09, .02, sides), 0x834029, .45, 1.656, -.21);
    box(.464, .37, .625, .385, .74, .125, coral, .062);
    bead(.374, .32, .704, .09, .09, .084, gold);
    box(-.31, .478, .624, .764, .563, .104, glass, .05);
    box(-.31, .208, .693, .819, .127, .231, gold, .06);
    for (const x of [-.5, -.29, -.08]) bead(x, .393, .708, .208, .241, .196, x === -.29 ? gold : 0xc2814a);
    for (let i = -3; i <= 3; i++) {
      const awning = new RoundedBoxGeometry(.258, .195, .65, 1, .085);
      add(awning.rotateX(.49), i % 2 ? blue : cream, i * .245, 1.005, .712);
    }
    return finish();
  }

  if (kind === "restaurant") {
    // Turned earthenware bowl, rolled rim, dumplings and a coral spoon.
    const profile = [[0, 0], [.49, 0], [.56, .1], [.83, .32], [.97, .65],
      [1, .86], [.97, .92], [.88, .92], [.83, .78], [0, .73]];
    add(new THREE.LatheGeometry(profile.map(([x, y]) => new THREE.Vector2(x, y)), sides + 4), cream);
    add(new THREE.CylinderGeometry(.86, .8, .1, sides + 4), 0x9b522e, 0, .79);
    const ingredients = [0xe39349, gold, 0xc46734, wheat, 0xb77a44];
    for (let i = 0; i < 13; i++) {
      const angle = i * 2.4, radius = .196 * Math.sqrt(i);
      bead(Math.cos(angle) * radius, 1.03 - radius * .23, Math.sin(angle) * radius,
        .37, .34, .37, ingredients[i % ingredients.length]);
    }
    for (const dz of [-.35, -.16]) box(.28, 1.24, dz, 1.47, .086, .086, 0x9d5121, 0, .31);
    bead(.32, 1.07, .38, .53, .17, .4, coral);
    box(.73, 1.24, .38, .72, .12, .15, coral, .055, .42);
    return finish();
  }

  if (kind === "school") {
    box(0, .45, 0, 1.8, .9, 1.21, wheat, .11);
    for (const sign of signs) {
      const roof = new RoundedBoxGeometry(2, .16, .86, 1, .075);
      add(roof.rotateX(sign * .4), gold, 0, 1.02, sign * .34);
      for (const y of [.26, .65]) {
        for (const x of [.39, .69]) box(sign * x, y, .61, .207, .25, .095, blue, mobile ? 0 : .047);
        for (const z of [-.24, .24]) box(sign * .9, y, z, .056, .24, .24, blue);
      }
    }
    box(0, .23, .616, .36, .46, .12, blue, .06);
    box(0, 1.26, 0, .53, .51, .48, cream, .065);
    disc(0, 1.32, .25, .155, .05, 0x92562e);
    bead(0, 1.31, .29, .2, .24, .12, gold);
    bead(0, 1.53, 0, .69, .36, .59, gold);
    box(0, 1.77, 0, .056, .39, .056, wheat);
    box(.17, 1.85, 0, .32, .18, .078, coral, .035);
    return finish();
  }

  const clinic = kind === "clinic", pharmacy = kind === "pharmacy", library = kind === "library";
  const paint = clinic || kind === "home" ? coral : pharmacy ? 0x56aa3e : library ? 0x9875bc : 0x13a5a1;
  box(0, .44, 0, 1.68, .88, 1.26, wheat, .12);
  // Close both ends under the paired sloping roof panels.
  const gable = new THREE.CylinderGeometry(1, 1, 1.24, 3).rotateX(-Math.PI / 2).scale(.97, .4, 1);
  add(gable, wheat, 0, 1.01, 0);
  for (const s of signs) {
    box(s * .446, 1.135, 0, 1.22, .205, 1.49, paint, .096, -s * .59);
    box(s * .84, .46, .05, .09, .32, .37, clinic || pharmacy ? gold : blue, mobile ? 0 : .044);
  }
  const chimney = kind === "community_center" ? coral : wheat;
  add(new THREE.CylinderGeometry(.13, .155, .46, sides), chimney, .48, 1.34, -.22);
  add(new THREE.CylinderGeometry(.084, .084, .02, sides), 0x834029, .48, 1.57, -.22);
  if (kind === "home") {
    box(.268, .32, .639, .49, .64, .156, blue, .075);
    box(-.404, .485, .634, .349, .422, .15, blue, .074);
    return finish();
  }
  box(0, .235, .639, .39, .47, .128, blue, .064);
  if (clinic || pharmacy) {
    disc(0, .88, .657, .388, .118, cream);
    box(0, .88, .735, .613, .184, .114, paint, mobile ? 0 : .055);
    box(0, .88, .736, .184, .613, .114, paint, mobile ? 0 : .055);
  } else if (library) {
    box(0, .846, .67, 1.53, .12, .154, cream, .055);
    for (const s of signs) {
      add(new THREE.CylinderGeometry(.085, .092, .78, sides), cream, s * .61, .4, .664);
      box(s * .61, .076, .664, .247, .15, .21, cream);
    }
    for (const [i, tint] of [blue, gold, coral].entries()) {
      const x = -.48 + (i % 2) * .055;
      box(x, .077 + i * .154, .761, .63, .15, .386, tint, .046);
      box(x + .045, .077 + i * .154, .949, .51, .069, .029, cream);
    }
  } else {
    disc(0, .916, .655, .194, .12, paint);
    for (const s of signs) box(s * .49, .458, .636, .27, .33, .13, blue, .065);
    box(0, .08, 0, 1.69, .16, 1.28, gold, .074);
  }
  return finish();
}
