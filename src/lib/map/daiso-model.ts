import type { Piece } from "./osaek";

const red = 0xe52b37, ruby = 0xb7182b, milk = 0xfff8e7, sea = 0x28526a, glass = 0x99deeb;

// A miniature shopping bag on the roof. Its folded sides and loop also
// read from above. Shared stores only receive this piece of the model.
export function daisoSign(x:number, y:number, z:number, size:number, box:Piece, bead:Piece) {
  const u = size / 50;
  box(x,y,z,50*u,43*u,20*u,red);
  box(x,y+19*u,z,51*u,6*u,21*u,ruby);
  box(x,y+22*u,z,40*u,2*u,12*u,sea);
  for (const side of [-1,1]) {
    box(x+side*23*u,y,z,6*u,34*u,8*u,ruby);
    box(x+side*11*u,y+25*u,z+8*u,6*u,18*u,6*u,milk,-side*.12);
    bead(x+side*9*u,y+2*u,z+10*u,6*u,7*u,4*u,milk);
  }
  box(x,y+33*u,z+8*u,26*u,6*u,6*u,milk);
  bead(x,y-6*u,z+10*u,11*u,6*u,4*u,milk);
  bead(x,y-4*u,z+11*u,13*u,5*u,4*u,red);
}

export function daisoModel(floors:string, box:Piece, bead:Piece) {
  const upper = floors === "1~3" ? 2 : 1;
  const roof = 63 + 32*upper;
  box(0,4,0,170,12,117,sea);
  box(0,11,0,166,8,113,0xf6dec2);
  box(0,(roof+13)/2,-5,150,roof-13,87,milk);
  // Wraparound shop windows and slim floor separators.
  for (let level=0; level<upper; level++) {
    const y = 80 + level*32;
    box(0,y,39,138,24,6,sea);
    for (const x of [-52,-26,0,26,52]) box(x,y+1,42,22,18,5,glass);
    for (const side of [-1,1]) {
      box(side*75,y,-6,5,23,67,sea);
      for (const z of [-27,-6,15]) box(side*77,y+1,z,5,17,17,glass);
    }
    box(0,y+15,-5,153,5,93,0xf8d8bf);
  }
  box(0,roof+4,-5,159,12,98,red);
  box(0,roof+11,-5,145,6,84,0xffe3b9);
  daisoSign(0,roof+30,17,62,box,bead);
  // Twin sliding doors and two little displays of stacked housewares.
  box(0,34,39,46,42,9,sea);
  box(0,61,44,161,15,22,red);
  box(0,54,51,150,4,10,0xffc65c);
  for (const side of [-1,1]) {
    box(side*10,33,44,17,34,4,glass);
    box(side*4,32,47,3,12,3,milk);
    box(side*48,35,39,41,34,7,sea);
    box(side*48,36,43,36,29,4,glass);
    box(side*48,19,48,41,10,14,milk);
    for (const i of [-1,0,1]) {
      const h = i===0 ? 17 : 11;
      const color = i===0 ? 0xffaf28 : side>0 ? 0x52b591 : 0xfc7560;
      box(side*48+i*12,24+h/2,48,11,h,10,color);
      box(side*48+i*12,24+h,48,12,4,11,milk);
    }
  }
}
