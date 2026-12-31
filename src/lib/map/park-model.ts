import type { Piece } from "./osaek";
import type { Site } from "./sites";

export function parkModel(site:Site, box:Piece, bead:Piece, cone:Piece) {
  const lawn=0x93c85b, pine=0x257754, leaf=0x5fa045, sand=0xffdb95, bark=0x965430;
  bead(0,0,0,174,23,140,0x628e43);
  bead(0,5,0,171,21,135,lawn);
  for (let i=-3;i<=3;i++) {
    const z=i*15;
    bead(9*Math.sin(i*.93),16-Math.abs(i)*.85,z,28,4,24,sand);
  }
  for(const [x,z,h] of [[-58,0,59],[-38,-30,71],[25,-38,57],[58,-12,66],[62,13,43]]) {
    box(x,22,z,7,25,6,bark);
    if (x>30) {
      cone(x,37,z,35,h*.65,35,pine);
      cone(x,49,z,27,h*.65,27,0x34915a);
    } else {
      bead(x,39,z,32,h*.58,34,pine);
      bead(x+8,47,z,26,h*.5,25,leaf);
      bead(x-8,50,z-3,16,h*.31,20,0x94c94b);
    }
  }
  if (site.id === "goindol-park") {
    for (const dx of [-1,1]) box(dx*17,27,5,17,27,27,0x87786e,dx*-.17);
    box(0,47,4,69,19,40,0xbcb198,-.06);
    bead(-16,57,6,23,6,18,0x789442);
  } else if (site.id === "malgeumteo-park") {
    // The Ecorium has its own surveyed anchor. Keep the park's water feature distinct.
    bead(-16,16,3,57,5,42,0x5cb5ca);
    for(const x of [-24,-13,-2]) bead(x,25,4,6,x===-13?28:19,6,0xb2edee);
    bead(28,16,15,44,5,32,0x59c0d6);
  } else if (site.category === "체육공원") {
    box(0,17,2,75,6,59,0xc36849);
    box(0,21,2,69,3,53,0xfff9cd);
    for(const s of [-1,1]) {
      box(16*s,23,2,29,2,46,0x34a08b);
      box(31*s,31,2,3,19,3,0x455369);
      box(31*s,42,2,4,11,18,0xfff9de);
    }
  } else {
    for (const dx of [-48,-20]) box(dx,20,26,5,17,12,bark);
    box(-34,26,26,43,6,16,0xf29442);
    box(-34,35,18,43,13,5,bark);
    for (let i=0;i<3;i++) bead(25+i*10,20,35-i*5,16,13,18,i%2 ? 0xf26d63 : 0xffb325);
  }
}
