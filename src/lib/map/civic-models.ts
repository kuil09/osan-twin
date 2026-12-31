import type { Piece } from "./osaek";

// Modelled from the south facades. The window rows are continuous under the
// white mullions, so that the glass remains readable at street and city scales.
export function civicBuildings(city: boolean, box: Piece, bead: Piece) {
  const ivory=0xffefd7, chalk=0xf9f7e8, stone=0xd3bd9e, aqua=0x55a8b2, blue=0x2585bd;
  const navy=0x1d4560, ink=0x1c596c, brass=0xffb434, red=0xf05439;
  const facade = (x:number,y:number,z:number,w:number,h:number,columns:number,rows:number,glass:number) => {
    box(x,y,z,w,h,4,glass);
    for (let i=1;i<columns;i++) box(x-w*.5+i*w/columns,y,z+2.4,1.55,h,1.6,0x9cd4d8);
    for (let i=1;i<rows;i++) box(x,y-h*.5+i*h/rows,z+2.8,w,2,2.4,chalk);
  };
  box(0,1,0,184,9,104,stone);
  box(0,5,0,182,4,103,ivory);
  if (city) {
    // Long, stepped main building. The right wing includes a deep recess.
    box(7,33,-19,161,56,46,ivory);
    box(23,60,-18,110,4,48,stone);
    box(22,64,-16,86,6,39,ink);
    box(22,68,-15,101,4,43,ivory);
    facade(5,37,5,142,45,12,5,ink);
    for(const y of [25,34,43,52]) box(5,y,9,143,1.8,3,chalk);
    box(50,39,10,21,18,10,ivory);
    box(50,39,15,15,13,3,navy);
    box(9,57,10,54,7,4,chalk);
    for(const x of [-12,0,12]) box(x,57,12,8,2.5,2,x===0?blue:0x168866);
    // Sloping rounded glass annex to the left of the plaza.
    box(-62,32,3,52,52,77,ivory);
    bead(-62,54,3,52,23,78,chalk);
    box(-62,34,41,45,44,5,ink);
    bead(-62,53,41,45,17,5,ink);
    for (let i=-2;i<=2;i++) {
      const x=-62+i*8;
      box(x,35,44,1.4,47-Math.abs(i)*3,1.4,0x9cd4d8);
    }
    for(const y of [21,31,41,51]) box(-62,y,44,45,1.5,1.5,aqua);
    for(const x of [-87,-37]) box(x,34,8,3,42,58,ink);
    // Portico, steps and the C-shaped forecourt sculpture.
    box(-5,11,7,41,13,10,ink);
    box(-5,19,14,57,4,21,chalk);
    for(const x of [-27,17]) box(x,12,20,3,14,3,stone);
    bead(0,8,37,41,5,19,0xb6623b);
    for(let i=0;i<=9;i++){
      const a=(.45+i*.158)*Math.PI;
      box(10*Math.cos(a),21+10*Math.sin(a),37,6.4,3.2,4,chalk,a+Math.PI/2);
    }
    box(1,15,39,4,14,3,red);
  } else {
    // Osan police headquarters: offset blue curtain wall and limestone base.
    box(0,37,-14,174,63,55,chalk);
    facade(-2,55,14,164,27,14,2,blue);
    facade(25,34,15,110,17,10,3,0x1c6996);
    facade(-65,30,15,37,24,4,2,aqua);
    for(const x of [-40,-32,-24]) for(const y of [24,35]) box(x,y,15,4.5,8,5,blue);
    for(const x of [-68,-49,32,51,70]) box(x,14,14,14,11,5,ink);
    box(24,44,18,119,3.5,8,chalk);
    box(34,66,17,89,7,10,navy);
    box(34,70,20,94,3,15,chalk);
    for(const x of [-7,22,50,77]) box(x,64,22,3,10,3,chalk);
    for(const dx of [-1,1]) box(11+dx*6,68,28,14,4.8,4,brass,dx*.37);
    bead(11,65,29,10,10,5,brass);
    bead(11,65,32,5,5,2,navy);
    for(const x of [-58,-17,23,62]) box(x,72,-16,27,3,16,navy,0,0,.27);
    box(-5,16,16,39,18,10,ink);
    box(-5,24,21,47,3,17,chalk);
    for(const x of [-22,12]) box(x,15,25,3,18,3,ivory);
    for(const dx of [-1,1]) {
      box(-5+dx*5,14,22,8,13,3,aqua);
      box(-5+dx*5,14,24,1.5,4,2,ivory);
    }
  }
  for(const i of [-1,0,1]) {
    const x=(city?45:15)+i*13;
    box(x,23,35,1.8,33,1.8,navy);
    box(x-4,37,35,10,7,2,i===0?chalk:city?0x16a796:blue);
    if(!i) bead(x-4,37,36,4.7,4.7,1.8,red);
    bead(x,41,35,3,3,3,brass);
  }
  for (const x of city ? [71,81] : [-73,-51,60,76]) {
    box(x,13,31,3,13,3,0x825236);
    bead(x,19,32,18,11,14,0x146d53);
    bead(x+2,24,32,12,9,13,0x419553);
    bead(x-4,10,39,15,7,9,0x8ebe49);
  }
}
