import type { Piece } from "./osaek";

// Tile rolls run north to south, while the timber doors face the viewer.
export function heritage(kind: string, block: Piece, bead: Piece) {
  const box = (x: number, y: number, z: number, w: number, h: number, d: number, color: number, pitch=0, roll=0) =>
    block(x, y, z, w, h, d, color, roll, 0, pitch);
  const stone = 0xb5a995, ivory = 0xffedc4, pine = 0x168476, ink = 0x263857,
    vermilion = 0xc53c2a, gold = 0xffb938, jade = 0x47bfa1;
  if (kind === "dolmen") {
    bead(0, 14, 0, 219, 58, 157, 0x71b34b);
    for (const side of [-1, 1]) {
      box(side * 36, 52, 0, 36, 49, 59, 0x918682, 0, side * 0.14);
      bead(side * 73, 36, 35, 38, 26, 39, 0x398660);
      bead(side * 58, 41, 47, 24, 22, 24, 0xa3cf55);
    }
    box(0, 87, 0, 155, 36, 93, stone, -0.06, 0.08);
    bead(-39, 103, -7, 54, 12, 39, 0x839e56);
    return;
  }
  const fort = kind === "fortress";
  box(0, 8, 0, 199, 41, 132, 0x847c76);
  box(0, 31, 0, 202, 12, 137, stone);
  box(0, 40, 0, 169, 8, 109, ivory);
  for (const x of [-66, -22, 22, 66]) {
    for (const z of [-37, 37]) {
      box(x, 48, z, 17, 12, 17, stone);
      box(x, 73, z, 11, 52, 11, vermilion);
      box(x, 95, z, 23, 10, 21, pine);
      box(x, 101, z, 15, 6, 28, gold);
    }
  }
  if (fort) {
    for (const side of [-1, 1]) {
      for (let i = 0; i < 4; i++) {
        const x = side * (43 + 29 * i), z = 60 - i * i * 3;
        box(x, 18, z, 32, 44, 28, i % 2 ? stone : 0x998f88);
        box(x, 44, z, 23, 15, 23, 0xd6c8b2);
      }
    }
  } else {
    box(0, 71, 0, 133, 57, 73, vermilion);
    for (const x of [-44, 0, 44]) {
      for (const dx of [-8, 8]) {
        box(x + dx, 69, 38, 14, 40, 5, pine);
        box(x + dx, 76, 41, 9, 19, 3, ivory);
        bead(x + dx, 59, 42, 4, 4, 3, gold);
      }
    }
  }
  for (let i = 0; i < 3; i++) box(0, 18 + 7 * i, 80 - 8 * i, 56, 15, 19, stone);
  box(0, 105, 0, 175, 11, 110, pine);
  box(0, 112, 0, 189, 6, 117, jade);
  box(0, 100, 58, 44, 18, 6, ink);
  for (const x of [-11, 0, 11]) box(x, 100, 62, 6, 10, 3, gold);
  for (const sign of [-1, 1]) {
    box(0, 128, sign * 31, 196, 10, 75, ink, sign * 0.46);
    for (let j = -8; j <= 8; j++) {
      const rise = fort ? 10 * Math.pow(j / 8, 4) : 0;
      box(j * 11.5, 133 + rise / 2, sign * 32, 12, 10, 76,
        j % 2 ? 0x394e6a : 0x486382, sign * (0.46 - rise / 76));
      bead(j * 11.5, 116 + rise, sign * 66, 11, 10, 8, ink);
    }
    bead(sign * 92, 156, 0, 13, 18, 15, ink);
  }
  box(0, 149, 0, 195, 14, 16, ink);
}
