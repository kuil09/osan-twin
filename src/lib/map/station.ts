import type { Piece } from "./osaek";

export function station(box: Piece, bead: Piece) {
  const cream = 0xffedc6, navy = 0x153855, blue = 0x2267bc, red = 0xf55138, gold = 0xffad21;
  // Porcelain platform, scalloped awning, station clock and a two-car commuter train.
  box(0, 10, 0, 208, 30, 158, navy);
  box(0, 28, 0, 200, 14, 152, cream);
  box(0, 61, -31, 148, 60, 66, gold);
  box(0, 93, -31, 181, 22, 89, blue);
  box(0, 105, -31, 163, 10, 76, 0x5cbedc);
  bead(0, 98, 11, 59, 59, 18, navy);
  bead(0, 98, 18, 46, 46, 10, cream);
  box(0, 104, 24, 5, 17, 4, navy);
  box(6, 98, 24, 14, 5, 4, navy);
  for (const side of [-1, 1]) {
    const x = side * 45;
    box(x, 60, -1, 32, 43, 9, navy);
    box(x, 59, 40, 88, 47, 54, cream);
    box(x, 79, 40, 84, 12, 50, red);
    box(x, 47, 40, 88, 14, 55, blue);
    for (const dx of [-25, 0, 25]) box(x + dx, 63, 66, 18, 17, 6, navy);
    box(side * 89, 63, 40, 5, 21, 37, navy);
    for (const dz of [26, 54]) bead(side * 90, 48, dz, 6, 9, 9, gold);
    for (const dx of [-24, 24]) bead(x + dx, 38, 61, 15, 15, 12, navy);
  }
}
