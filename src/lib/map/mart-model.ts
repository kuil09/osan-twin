import type { Piece } from "./osaek";

const milk = 0xfff3d7, ink = 0x213548, rubber = 0x17273a, glass = 0x75ccdc;
const roof = 82;

// A freestanding trolley on the flat roof. Build both faces, so the
// basket, push bar and wheel hubs also work when the map is rotated.
function trolley(x: number, trim: number, box: Piece, bead: Piece) {
  const z = 8, steel = 0x42617b;
  for (const side of [-1, 1]) {
    const rail = z + side * 13;
    for (const axle of [-20, 26]) {
      // The tyres sit exactly on the roof. The outboard hubs keep the wheels
      // clear of the basket from the steep angle used on place selection.
      bead(x+axle, roof+8.5, z+side*19, 17,17,10, rubber);
      bead(x+axle, roof+8.5, z+side*23, 8,8,4, milk);
      box(x+axle, roof+14, z+side*16, 6,12,8, ink);
    }
    box(x+3, roof+19, rail, 56,5,6, ink);
    box(x-28, roof+39, rail, 6,44,6, ink, .33);
    box(x-41, roof+58, rail, 17,6,6, ink);
    box(x+34, roof+34, rail, 6,26,6, ink, -.32);
    for (const i of [-1,0,1]) box(x+5+i*14, roof+34, rail, 5,22,5, steel, -i*.09);
  }
  box(x+5, roof+23, z, 58,6,30, steel);
  box(x+5, roof+26, z, 53,5,23, 0xffd38c);
  for (const end of [-31,38]) box(x+end, roof+45, z, 7,7,31, ink);
  for (const side of [-1,1]) box(x+4, roof+45, z+side*13, 74,7,7, ink);
  box(x-48, roof+58, z, 10,9,36, trim);
  // Baguette with scored crust, milk bottle and an apple with a leaf.
  bead(x-16, roof+46, z, 15,40,16, 0xee9d3a, .33);
  bead(x-18.5, roof+54, z+6.4, 10,3.4,4, 0xffdc87, .16);
  bead(x-21, roof+60, z+4.8, 8,3.2,4, 0xffdc87, .16);
  box(x+3, roof+42, z-1, 17,32,17, milk);
  box(x+3, roof+59, z-1, 13,6,13, 0x2788b8);
  bead(x+21, roof+42, z, 25,28,23, 0xf13e32);
  box(x+22, roof+56, z, 3,9,3, 0x724832, -.28);
  bead(x+26, roof+58, z, 15,7,9, 0x4baf42, .53);
}

// Keep the same 186 × 144 lot for all three shops. The entrances and
// parapets are stylised landmarks, not surveyed floor plans.
export function martModel(id: string, box: Piece, bead: Piece, tenant = false) {
  const yellow = id === "emart-osan", arch = id === "lottemart-osan";
  const trim = yellow ? 0xffbc0d : arch ? 0xf03938 : 0xe33254;
  const frame = yellow ? 0x333b42 : arch ? 0xfff1d4 : 0x217783;
  const curb = 0x99715b, tile = 0xf4d3a4;
  // The uphill edge can sit 25 units above the centre on the local terrain.
  // Carry the plinth down the slope without raising the roof or widening the lot.
  box(0,-4,0,178,45,136,0x936650);
  box(0,18,0,186,14,144,curb);
  box(0,25,0,184,8,142,tile);
  box(0,30,52,60,4,35,milk);
  box(0,49,-9,154,41,91,milk);
  // Wrap the sides and back in a band of display glass.
  for (const s of [-1,1]) {
    box(s*76,46,-10,7,25,75,ink);
    for (const dz of [-33,-10,13]) box(s*79,47,dz,5,19,20,glass);
    box(s*37,46,-55,66,25,6,ink);
    for (const dx of [17,37,57]) box(s*dx,47,-58,18,18,4,glass);
    box(s*48,45,37,50,28,7,ink);
    for (const dx of [37,59]) box(s*dx,46,41,19,21,4,glass);
    box(s*48,33,41,51,6,10,frame);
  }
  box(0,63,-9,162,11,99,frame);
  box(0,71,-9,166,10,103,trim);
  box(0,77,-4,156,10,93,milk);
  // Set the paired doors forward of the shop windows.
  box(0,46,41,46,34,17,ink);
  for (const s of [-1,1]) {
    box(s*10,46,50,17,27,5,0x96e0ed);
    box(s*5,45,53,3,10,3,milk);
  }
  if (arch) {
    // Red barrel-vaulted entrance with a glazed fanlight.
    bead(0,57,43,58,31,19,ink);
    bead(0,56,47,49,26,16,glass);
    box(0,63,55,3,14,3,milk);
    for (const s of [-1,1]) box(s*28,43,46,10,29,18,trim);
    for (let i=-4;i<=4;i++) {
      const a=i*Math.PI/8, dx=28*Math.cos(a), dy=17*Math.sin(a);
      box(28*Math.sin(a),56+17*Math.cos(a),46,Math.hypot(dx,dy)*.42+2,9,21,trim,-Math.atan2(dy,dx));
    }
    box(0,57,52,62,6,16,trim);
  } else if (yellow) {
    // A projecting golden entry frame with dark fins and a short canopy.
    for (const s of [-1,1]) {
      box(s*24,46,46,8,35,17,trim);
      for (const dx of [33,43,53,63]) box(s*dx,63,41,5,9,6,0xffd44b);
    }
    box(0,63,45,58,11,22,trim);
    box(0,58,52,66,5,16,ink);
  } else {
    // A full-width shopping arcade on twin pairs of teal columns.
    for (const s of [-1,1]) {
      for (const x of [26,52]) box(s*x,44,52,6,32,10,frame);
      box(s*39,32,52,32,5,12,milk);
    }
    box(0,60,46,133,8,29,trim);
    box(0,65,47,72,6,22,milk);
  }
  for (const s of [-1,1]) {
    box(s*69,34,54,25,11,19,0xb96e46);
    bead(s*70,43,54,20,19,18,0x218356);
    bead(s*60,41,56,14,14,14,0x79bb3e);
  }
  trolley(tenant ? -17 : 2, trim, box, bead);
}
