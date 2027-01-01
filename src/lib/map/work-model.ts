import type { Piece } from "./osaek";

// Built with the same rounded, instanced pieces as the adjacent buildings.
// The footprint is a symbol, never a guess at the extent of a closed road.
export function workModel(road:boolean, planned:boolean, box:Piece, bead:Piece, cone:Piece) {
  const gold=0xffbe24, orange=0xf16327, navy=0x233849, glass=0x76cfdb, white=0xfff2d6;
  function bollard(x:number,z:number) {
    box(x,3,z,24,6,24,navy);
    cone(x,21,z,22,36,22,orange);
    cone(x,22,z,15,23,15,white);
    cone(x,28,z,11,19,11,orange);
  }
  if (planned) {
    // Folded blue plan, with a clock instead of running machinery.
    box(0,9,0,126,17,65,navy);
    for (const s of [-1,1]) box(s*36,42,0,12,68,12,white);
    box(0,78,0,129,85,18,0x336187);
    for (const s of [-1,1]) box(56*s,78,0,19,94,25,glass);
    bead(0,78,12,68,68,12,white);
    box(0,88,19,7,26,6,navy);
    box(9,72,19,25,7,6,navy,-.6);
    bead(0,78,23,11,11,5,orange);
    bollard(52,40);
    return;
  }
  if (road) {
    // Tracked excavator with two articulated joints and a curled bucket.
    for(const s of [-1,1]) {
      box(-26,16,s*29,112,33,22,navy);
      for(const x of [-64,-39,-14,11]) bead(x,16,s*39,21,21,6,0x638293);
    }
    box(-26,37,0,99,16,58,0x395267);
    box(-30,55,0,112,30,72,gold);
    for(const x of [-71,-61,-51]) box(x,54,36,5,16,5,navy);
    box(-19,89,0,58,56,61,navy);
    box(-19,91,0,47,40,63,glass);
    box(10,91,0,5,40,49,glass);
    box(-19,117,0,66,11,68,gold);
    bead(-37,126,0,15,14,15,orange);
    box(33,96,0,21,102,25,gold,-.48);
    box(74,110,0,18,82,20,gold,.47);
    box(90,61,0,9,48,14,navy);
    box(82,37,0,39,35,49,navy,-.27);
    box(64,24,0,36,10,51,0x405a6a,-.17);
    for(const [x,y] of [[14,56],[56,139],[92,75]]) {
      bead(x,y,0,26,26,30,orange);
      bead(x,y,0,13,13,33,navy);
    }
    bollard(36,46);
    bollard(-85,-44);
    return;
  }
  // Site slab, poured columns and a lattice crane with a suspended load.
  box(0,6,0,169,12,121,0xc38458);
  box(0,14,0,146,10,101,white);
  for (const x of [-60,-7,55]) for(const z of [-35,35]) box(x,38,z,14,49,14,0xbda68e);
  box(0,61,0,147,11,100,white);
  for (const x of [-55,-23]) box(x,113,-13,8,112,12,gold);
  for (let i=0;i<4;i++) box(-39,78+i*24,-13,40,7,9,orange,i%2?.65:-.65);
  box(-39,156,-13,43,31,36,navy);
  box(-39,157,-13,36,18,39,glass);
  box(4,175,-13,184,17,30,gold);
  box(-73,156,-13,31,27,34,orange);
  box(72,145,-13,5,53,5,navy);
  for (const s of [-1,1]) box(72+s*13,113,-13,37,5,6,navy,s*.58);
  box(72,101,-13,63,17,27,orange);
  bead(-40,190,-13,15,17,15,orange);
  bollard(62,59);
}
