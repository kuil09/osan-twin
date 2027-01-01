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

// +X is the nose, +Z the kerb. The home camera looks down on the roof
// and boarding side, so keep the yellow visor and two-leaf door legible there.
function villageBus(paint: number, size: number) {
  const { add, finish } = model();
  const ink = 0x193951, sky = 0x74c6d8, honey = 0xffbd39, pine = 0x125b50;
  const box = (color: number, x: number, y: number, z: number, w: number, h: number, d: number, r = 0) =>
    add(r ? new RoundedBoxGeometry(w, h, d, 1, r) : new THREE.BoxGeometry(w, h, d), color, x, y, z);

  // A shallow, bevelled clay stamp. Only its outer face is visible against
  // the body. A 3 × 3 grid uses 18 triangles per pane instead of 108 per box.
  const panel = (side: "front" | "rear" | "left" | "right", color: number,
    x: number, y: number, z: number, w: number, h: number, r: number) => {
    const face = new THREE.PlaneGeometry(1, 1, 3, 3);
    const { position } = face.attributes;
    for (let i = 0; i < position.count; i++) {
      const u = position.getX(i), v = position.getY(i);
      const rimX = Math.abs(u) > .4, rimY = Math.abs(v) > .4;
      const cut = rimX && rimY ? .32 * r : 0;
      position.setXYZ(i, Math.sign(u) * (w / 2 - (rimX ? cut : r)),
        Math.sign(v) * (h / 2 - (rimY ? cut : r)), rimX || rimY ? -.06 : .24);
    }
    face.computeVertexNormals();
    add(face.rotateY({ front: Math.PI / 2, rear: -Math.PI / 2, left: Math.PI, right: 0 }[side]), color, x, y, z);
  };

  box(paint, .02, 0, 0, 23.56, 13.5, 16.6, 2.3);
  box(cream, -.1, 6.1, 0, 22.9, 2.4, 16.5, 1.15);
  // Raised route board and ribbed roof vent. The live label supplies the
  // actual route number, so the shared geometry never hardcodes a route.
  box(honey, 8.45, 7.3, 0, 5.4, 2.9, 11.7, 1.2);
  panel("front", ink, 11.15, 7.25, 0, 9.4, 2.1, .55);
  for (const z of [-2.6, 0, 2.6])
    add(new THREE.PlaneGeometry(1.6, .82).rotateY(Math.PI / 2), 0xffed93, 11.42, 7.25, z);
  box(paint, -3.75, 7.38, 0, 10, 1.74, 9.5, .84);
  for (const x of [-6.05, -3.75, -1.45]) box(pine, x, 8.26, 0, 1.05, .3, 6.5);

  panel("front", ink, 11.8, 1.37, 0, 12.8, 6.9, 1.12);
  panel("front", glass, 12.05, 1.37, 0, 11.3, 5.45, .86);
  box(sky, 12.31, 2.9, 2.3, .13, .72, 4.1);
  panel("rear", glass, -11.69, 1.52, 0, 11.8, 5.75, .95);
  box(sky, -11.95, 2.66, -2.34, .1, .68, 4.35);
  box(cream, -11.72, -2.1, 0, .32, 1.1, 12);
  box(honey, -11.74, -4.55, 0, .42, 1.72, 4.1);
  const grille = new THREE.TorusGeometry(2.75, .52, 4, 6, 1.92);
  add(grille.rotateZ(-Math.PI / 2 - .96).rotateY(Math.PI / 2), ink, 11.88, -1.7, 0);

  for (const side of [-1, 1]) {
    // Yellow mirrors bracket the cab even when viewed from the roof.
    box(ink, 10.12, 3.67, side * 9.11, .9, .81, 3.64);
    add(new THREE.IcosahedronGeometry(1).scale(1.12, 2.05, 1.21), honey, 10.12, 2.44, side * 10.72);
    const face = side > 0 ? "right" : "left";
    for (const x of [-6.5, 0, 6.5]) {
      if (side > 0 && x === 0) continue;
      panel(face, glass, x, 1.58, side * 8.3, 5.68, 5.92, .85);
      box(sky, x, 3.17, side * 8.55, 3.75, .62, .18);
    }
    box(cream, 0, -2.2, side * 8.26, 19.5, 1.19, .48);
    add(new THREE.SphereGeometry(1, 8, 4).scale(.857, 1.4, 1.42), 0xffed93, 11.93, -3.66, side * 4.8);
    panel("rear", 0xf36248, -11.76, -3.94, side * 5, 1.62, 2.43, .52);
    for (const x of [-7, 7]) {
      add(new THREE.CylinderGeometry(3.3, 3.3, 2.4, 12).rotateX(Math.PI / 2), 0x322f40, x, -6.2, side * 7.9);
      add(new THREE.CylinderGeometry(1.76, 1.76, .44, 8).rotateX(Math.PI / 2), cream, x, -6.2, side * 9.1);
      add(new THREE.CylinderGeometry(.86, .86, .2, 6).rotateX(Math.PI / 2), honey, x, -6.2, side * 9.3);
    }
  }
  panel("right", honey, 0, -.51, 8.35, 6.2, 11.75, .84);
  for (const x of [-1.23, 1.23]) panel("right", ink, x, .13, 8.58, 1.97, 7.88, .54);
  box(ink, 0, -5.89, 8.59, 6.04, .8, .82);
  // A narrower body leaves room for both mirrors within the old footprint.
  return finish().scale(size, size, size * .8);
}

export function busGeometry(paint: number, mobile: boolean, village = false) {
  const size = mobile ? 44 / 30 : 1;
  if (village) return villageBus(paint, size);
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

  // At city scale keep the same shelter and sign silhouette without
  // spending hundreds of triangles on sub-pixel bevels and bench legs.
  if (kind === "stop-distant") {
    box(-.18,.75,-.36,1.29,1.4,.12,glass);
    for (const x of [-.82,.46]) box(x,.69,0,.25,1.38,.88,blue);
    box(-.18,1.4,0,1.63,.42,1.13,wheat);
    box(-.18,.4,.075,1.04,.16,.57,gold);
    box(.84,.49,.35,.13,.98,.13,blue);
    disc(.84,1.03,.35,.29,.144,blue);
    box(.84,1.03,.44,.37,.22,.068,cream);
    return finish();
  }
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

  // Rounded horizontal slabs use a short outline rather than a bevel mesh
  // on every edge. This keeps the large, repeated rooflines inexpensive.
  function slab(x: number, y: number, z: number, w: number, h: number, d: number, paint: number, r: number) {
    const outline = new THREE.Shape();
    const a = w / 2, b = d / 2;
    outline.moveTo(-a + r, -b);
    outline.lineTo(a - r, -b);
    outline.quadraticCurveTo(a, -b, a, -b + r);
    outline.lineTo(a, b - r);
    outline.quadraticCurveTo(a, b, a - r, b);
    outline.lineTo(-a + r, b);
    outline.quadraticCurveTo(-a, b, -a, b - r);
    outline.lineTo(-a, -b + r);
    outline.quadraticCurveTo(-a, -b, -a + r, -b);
    const geo = new THREE.ExtrudeGeometry(outline, { depth: h, bevelEnabled: false, curveSegments: 2 });
    add(geo.rotateX(-Math.PI / 2), paint, x, y - h / 2, z);
  }

  if (kind === "school") {
    const yellow = 0xffca46, sky = 0x328dce, navy = 0x214979, white = 0xfffbec;
    // Low classroom wings around a small front court. Windows wrap around
    // the ends and rear so the building still reads as a school in orbit.
    slab(0, .045, 0, 1.99, .09, 1.49, 0x8cc269, .14);
    box(0, .089, .455, 1.52, .034, .56, 0xf5ca93);
    box(0, .433, -.179, 1.88, .72, .89, yellow, .078);
    slab(0, .8, -.179, 1.95, .1, .98, 0xe88c2c, .096);
    box(0, .862, -.179, 1.81, .034, .86, 0xffdb64);
    for (const side of signs) {
      for (const y of [.282, .601]) {
        for (const x of [.45, .741]) {
          box(side*x, y, .268, .218, .205, .048, sky);
          if (!mobile) box(side*x, y + .054, .294, .18, .033, .013, 0x98def3);
        }
        for (const z of [-.364, -.015]) box(side*.942, y, z, .032, .2, .235, sky);
        box(side*.61, y, -.633, .507, .195, .032, sky);
      }
      box(side*.595, .437, .274, .628, .053, .074, white);
      box(side*.857, .154, .467, .192, .161, .361, 0x52a260, mobile ? 0 : .08);
      if (!mobile) {
        box(side*.59, .113, .507, .054, .016, .324, white);
        bead(side*.855, .244, .535, .17, .16, .174, 0xbacc49);
      }
    }
    // Recessed glass doors, wide steps and a bright entrance canopy.
    box(0, .637, .119, .602, 1.117, .661, white, .074);
    box(0, .363, .456, .41, .448, .048, navy);
    box(0, .361, .489, .038, .42, .027, white);
    box(0, .144, .526, .64, .076, .241, white);
    box(0, .116, .668, .712, .04, .116, cream);
    slab(0, .601, .482, .686, .096, .308, coral, .062);
    box(0, .925, .453, .522, .53, .045, yellow);
    slab(0, 1.208, .122, .698, .088, .745, white, .074);
    // A broad white dial and raised hands stay legible at map scale.
    const dial = (r: number, z: number, color: number) =>
      add(new THREE.CylinderGeometry(r, r, .043, mobile ? 14 : 24).rotateX(Math.PI/2), color, 0, .928, z);
    dial(.25, .489, navy);
    dial(.213, .518, white);
    box(-.047, .964, .548, .155, .045, .026, navy, 0, -.65);
    box(.062, .989, .552, .202, .044, .027, navy, 0, .78);
    add(new THREE.CylinderGeometry(.033, .033, .023, 6).rotateX(Math.PI / 2), coral, 0, .928, .57);
    if (!mobile) {
      for (const s of signs) {
        box(0, .928 + .173*s, .544, .025, .049, .017, navy);
        box(.173*s, .928, .544, .049, .025, .017, navy);
      }
    }
    // Keep the flag a solid folded sheet, visible from either side.
    add(new THREE.CylinderGeometry(.023, .028, .343, 6), navy, 0, 1.407, .087);
    const flag = new THREE.BoxGeometry(.38, .174, .033, mobile ? 4 : 8, 1, 1);
    const p = flag.attributes.position;
    for (let i = 0; i < p.count; i++) {
      const t = p.getX(i) / .38 + .5, wave = Math.sin(2*Math.PI*t);
      p.setY(i, p.getY(i) + .025*wave - .018*t);
      p.setZ(i, p.getZ(i) + .063*wave);
    }
    flag.computeVertexNormals();
    add(flag, 0xf04c38, .199, 1.46, .087);
    return finish();
  }

  if (kind === "library") {
    const binding = 0x61488f, pages = 0xfff7dd, ribbon = 0xe94651;
    // Pull the glazing back between two shelves, leaving a sheltered lobby.
    slab(0, .05, 0, 1.88, .1, 1.69, binding, .13);
    box(0, .454, -.139, 1.624, .73, 1.08, 0xb49ace, .075);
    box(0, .474, .412, .775, .684, .066, 0x325182);
    for (const side of signs) {
      box(side*.167, .44, .453, .272, .56, .045, 0x5caed3);
      box(side*.05, .421, .493, .032, .19, .046, gold);
      box(side*.799, .446, -.225, .069, .428, .63, 0x5479a2);
      if (!mobile) {
        box(side*.837, .446, -.225, .027, .428, .041, cream);
        box(side*.42, .458, -.682, .582, .376, .032, blue);
      }
    }
    box(0, .115, .635, .78, .076, .51, pages);
    box(0, .055, .903, .934, .11, .143, wheat);
    const spines = [0x45aaa5, 0xffac54, 0xe87874, 0x71b4dd, 0x9b71bf, 0x6ec6a2];
    spines.forEach((color, i) => {
      const x = (i < 3 ? -1 : 1) * (.421 + (i % 3) * .189);
      const z = .519 + .024 * Math.sin(i * 2);
      box(x, .481, z - .05, .188, .795, .37, color);
      add(new THREE.CylinderGeometry(.095, .095, .795, mobile ? 4 : 6, 1, false, -Math.PI / 2, Math.PI),
        color, x, .481, z + .135);
      box(x, .664, z + .228, .142, .054, .024, pages);
      if (!mobile) box(x, .231, z + .228, .139, .028, .023, cream);
    });
    slab(0, .836, -.004, 1.825, .124, 1.454, binding, .093);

    // The cover and both page blocks bend down into the central gutter.
    // Extrude the entire spread at once to avoid a mirrored seam or z-fighting.
    const spread = (width: number, depth: number, y: number, thickness: number,
      arch: number, color: number, bevel = 0) => {
      const shape = new THREE.Shape();
      const n = mobile ? 5 : 6;
      const curve = (i: number, upper: boolean) => {
        const t = Math.abs(i / n);
        const lift = .123*t + arch * (upper ? 1 : .36) * Math.sin(Math.PI*t);
        return [width*i/n, y + lift + (upper ? thickness : 0)] as const;
      };
      shape.moveTo(...curve(-n, false));
      for (let i = -n+1; i <= n; i++) shape.lineTo(...curve(i, false));
      for (let i = n; i >= -n; i--) shape.lineTo(...curve(i, true));
      shape.closePath();
      add(new THREE.ExtrudeGeometry(shape, {
        depth, bevelEnabled: bevel > 0, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 1,
      }), color, 0, 0, -depth/2);
    };
    spread(.97, 1.615, .778, .118, .046, binding, .023);
    spread(.909, 1.534, .832, .25, .22, pages, .018);
    spread(.914, 1.577, .976, .025, .116, 0xe6b578);
    // A fabric bookmark lies on the right page, turns over the fore-edge,
    // then ends in a split tail. Its end stays clear of the entrance.
    const tail = new THREE.Shape();
    tail.moveTo(.358, 1.38);
    tail.lineTo(.582, 1.412);
    tail.lineTo(.582, .827);
    tail.lineTo(.47, .935);
    tail.lineTo(.358, .827);
    tail.closePath();
    add(new THREE.ExtrudeGeometry(tail, { depth: .042, bevelEnabled: false }), ribbon, 0, 0, .779);
    box(.47, 1.374, .026, .229, .061, 1.588, ribbon, 0, .101);
    if (!mobile) {
      for (const z of [-.34, -.105, .13]) box(-.519, 1.388, z, .231, .016, .033, 0xe6b578, 0, -.065);
    }
    return finish();
  }

  if (kind === "pharmacy") {
    // Flat awning and a two-colour capsule that reads from street and roof.
    const green = 0x36965a;
    box(0, .48, 0, 1.68, .96, 1.26, wheat, .12);
    box(0, .96, 0, 1.96, .26, 1.5, green, .125);
    box(0, .26, .64, .38, .52, .12, glass, .055);
    for (const side of signs) {
      box(side*.51, .44, .64, .39, .42, .08, blue, mobile ? 0 : .04);
      box(side*.51, .22, .66, .49, .085, .14, cream);
      const tint = side===1 ? cream : gold;
      const dx = side*.25*Math.cos(.47), dy = side*.25*Math.sin(.47);
      add(new THREE.CylinderGeometry(.218,.218,.25,sides,1,true).rotateZ(.47-Math.PI/2),
        tint,dx/2,1.33+dy/2,.13);
      bead(dx,1.33+dy,.13,.436,.436,.436,tint);
    }
    return finish();
  }
  const clinic = kind === "clinic";
  const paint = clinic || kind === "home" ? coral : 0x13a5a1;
  box(0, .44, 0, 1.68, .88, 1.26, wheat, .12);
  // Close both ends under the paired sloping roof panels.
  const gable = new THREE.CylinderGeometry(1, 1, 1.24, 3).rotateX(-Math.PI / 2).scale(.97, .4, 1);
  add(gable, wheat, 0, 1.01, 0);
  for (const s of signs) {
    box(s * .446, 1.135, 0, 1.22, .205, 1.49, paint, .096, -s * .59);
    box(s * .84, .46, .05, .09, .32, .37, clinic ? gold : blue, mobile ? 0 : .044);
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
  if (clinic) {
    disc(0, .88, .657, .388, .118, cream);
    box(0, .88, .735, .613, .184, .114, paint, mobile ? 0 : .055);
    box(0, .88, .736, .184, .613, .114, paint, mobile ? 0 : .055);
  } else {
    disc(0, .916, .655, .194, .12, paint);
    for (const s of signs) box(s * .49, .458, .636, .27, .33, .13, blue, .065);
    box(0, .08, 0, 1.69, .16, 1.28, gold, .074);
  }
  return finish();
}
