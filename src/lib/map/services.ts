import type { Piece } from "./osaek";

export function services(kind: string, box: Piece, bead: Piece, cone: Piece) {
  const navy = 0x183351, blue = 0x2377cc, glass = 0x69cbea, cream = 0xffefd2;
  const red = 0xe73a2a, gold = 0xffb822, pine = 0x17846a, mint = 0x6fbe63;
  const camp = kind === "camping";
  if (camp) {
    bead(0, 10, 0, 243, 44, 190, pine);
    bead(0, 19, 0, 233, 33, 184, mint);
    // Canvas tents with rolled seams, dark triangular doors and pennants.
    for (const side of [-1, 1]) {
      const tx = side * 49, tz = side * 15;
      cone(tx, 60, tz, 94, 66, 94, side < 0 ? gold : 0xff7743);
      cone(tx, 49, tz + 24, 43, 42, 43, navy);
      for (const edge of [-1, 1]) {
        box(tx + edge * 13, 60, tz + 22, 4, 70, 4, cream, edge * 0.4);
      }
      box(tx, 96, tz, 4, 32, 4, 0x925634);
      box(tx + 10, 106, tz, 22, 12, 5, side < 0 ? red : blue);
    }
    for (const [dx, dz, h] of [[-84, 18, 48], [-8, -54, 66], [64, -42, 73], [92, -19, 52]]) {
      box(dx, 43, dz, 10, 37, 10, 0x965838);
      cone(dx, 47 + h * .24, dz, 46, h, 46, pine);
      cone(dx, 47 + h * .48, dz, 36, h * .85, 36, 0x269965);
    }
    for (const s of [-1, 1]) box(s * 6, 36, 53, 38, 10, 12, 0x985033, s * .33);
    bead(0, 51, 53, 25, 38, 22, red, -.2);
    bead(0, 48, 61, 15, 21, 13, gold);
    return;
  }

  const paint = red;
  box(0, 12, 0, 215, 30, 164, navy);
  box(0, 29, 0, 208, 14, 158, 0xb0becb);
    // Engine bays, striped shutters and a lookout tower.
    box(-22, 70, -31, 139, 77, 76, red);
    box(-22, 110, -31, 151, 13, 90, cream);
    for (const dx of [-54, 10]) {
      box(dx, 64, 9, 52, 58, 7, navy);
      for (const dy of [56, 66, 76, 86]) box(dx, dy, 14, 43, 7, 5, 0x96b1c5);
      box(dx, 100, 10, 41, 8, 6, gold);
    }
    box(68, 81, -30, 45, 102, 68, cream);
    box(68, 113, -30, 47, 21, 71, navy);
    box(68, 134, -30, 59, 16, 79, red);
    bead(68, 148, -30, 17, 20, 17, gold);
    for (const dy of [58, 72, 86]) box(68, dy, 6, 26, 7, 5, red);
  // Side-on rescue ladder truck.
  const width = 138;
  box(0, 58, 49, width, 28, 47, red);
  box(0, 56, 73, width - 6, 9, 5, cream);
  box(width / 2, 51, 49, 8, 10, 48, navy);
  box(width / 2, 64, 49, 6, 9, 33, gold);
    box(43, 78, 49, 44, 34, 43, red);
    box(43, 81, 71, 32, 18, 5, navy);
    box(65, 81, 49, 5, 18, 35, glass);
    for (const dz of [36, 60]) box(-24, 81, dz, 102, 8, 7, cream);
    for (let dx = -66; dx <= 18; dx += 14) box(dx, 81, 48, 5, 5, 27, cream);
    bead(42, 98, 49, 17, 15, 19, gold);
  for (const dx of [-49, -18, 44]) {
    bead(dx, 46, 70, 30, 30, 17, navy);
    bead(dx, 46, 78, 14, 14, 5, cream);
  }
}
