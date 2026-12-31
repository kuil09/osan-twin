import type { Site } from "./sites";

export const osaek: Site = {
  id: "osaek-market", name: "오산오색시장", model: "market", category: "전통시장",
  // Aisle centre, between the two ends of OSM way 1423847433. The customer service
  // building (pl-001) is on another block, beside Seongho Elementary School.
  lon: 127.06976345, lat: 37.15227025, address: "경기도 오산시 오산로272번길 22 (고객지원센터)",
  referenceDate: "2025-08-21", checkedAt: "2026-12-31",
  url: "https://pf.kakao.com/_xfqIxlG",
  coordSource: "https://www.openstreetmap.org/way/1423847433",
  hoursSource: "https://gnews.gg.go.kr/news/news_detail.do?number=202609292242237317C076&s_code=C076",
  hours: "0800-1900", yearRound: true,
  note: "상설 점포는 장날이 아니어도 열어요. 점포마다 영업시간과 쉬는 날이 달라요.",
};

export type Piece = (x:number, y:number, z:number, w:number, h:number, d:number, paint:number,
  roll?:number, yaw?:number, pitch?:number) => void;

// South gate, covered north–south arcade and pavement vendors, all solid geometry.
// Reuse the public model instances so the entire market needs no extra draw calls.
export function marketStalls(box: Piece, bead: Piece) {
  const cream = 0xfff3cd, butter = 0xffce49, russet = 0xb75330, cocoa = 0x663b35;
  const sea = 0x18746e, red = 0xf14839, orange = 0xff912b, leaf = 0x5fb83e;
  const hues = [0x9b65c6, 0x31ac85, butter, orange, red];
  box(0, 3, 0, 181, 16, 236, 0xae6942);
  box(0, 12, 0, 178, 9, 233, 0xf6d197);
  box(0, 16, 0, 60, 3, 228, 0xffe5be);
  for (const side of [-1, 1]) {
    box(side * 20, 18, 0, 3, 2, 226, side < 0 ? orange : sea);
    // Four open shop bays per side with alternating canvas and scalloped edges.
    for (let i=0; i<4; i++) {
      const z = -87 + i*41, shade = hues[side < 0 ? i : 4-i];
      box(side*61, 39, z, 42, 46, 40, cream);
      box(side*40, 39, z, 5, 36, 32, cocoa);
      box(side*62, 63, z, 49, 9, 41, shade);
      box(side*61, 68, z, 35, 4, 35, cream);
      for (let j=-2; j<=2; j++) {
        const tint = j % 2 ? cream : shade;
        box(side*36, 57, z+j*7.8, 32, 6, 8.1, tint, side*.28);
        bead(side*21, 51, z+j*7.8, 8, 11, 8, tint);
      }
      box(side*33, 24, z, 17, 14, 29, russet);
      box(side*32, 30, z, 19, 5, 31, orange);
      for (let j=-1; j<=1; j++) bead(side*32, 35, z+j*8, 11, 11, 10, [orange,red,leaf,butter][i]);
    }
    for (const z of [-102,-50,2,54]) {
      box(side*36, 47, z, 6, 65, 6, sea);
      box(side*35, 78, z, 11, 6, 10, butter);
    }
    // Crates facing the street. Keep the central walking lane open.
    for (let i=0; i<2; i++) {
      const x=side*(38+i*30), z=90-i*8;
      const fruit = i ? (side < 0 ? orange : red) : (side < 0 ? leaf : butter);
      box(x, 24, z, 29, 16, 29, cocoa);
      for (const y of [22,30]) box(x, y, z+14, 29, 5, 3, 0xe5964c);
      for (const dx of [-7,5]) for (const dz of [-6,5])
        bead(x+dx,36,z+dz,14,14,14,fruit);
      bead(x,44,z,14,13,14,fruit);
      bead(x+4,51,z,10,5,6,0x218554,.46);
    }
    // Street parasols. Five rounded overlapping canvas panels and a brass cap.
    const px = side*65, pz = 69;
    box(px, 44, pz, 4, 57, 4, cocoa);
    for (let i=0; i<5; i++) {
      const a=i*2*Math.PI/5;
      bead(px+Math.sin(a)*12, 65, pz+Math.cos(a)*12, 28, 11, 31,
        hues[(i+(side<0?1:3))%5],0,a,.33);
    }
    bead(px, 71, pz, 18, 10, 18, butter);
  }
  // Curved clerestory. Each rib follows the same arc as the glazed panes.
  for (let i=-4; i<=4; i++) {
    const a=i*.26, x=Math.sin(a)*40, y=63+Math.cos(a)*40;
    box(x,y, -25, 11.8, 5, 165, i%2 ? 0x68bdca : 0x8cdad7, -a);
    for (const z of [-105,-63,-22,19,56]) box(x, y+2, z, 12.2, 6, 5, cream,-a);
  }
  // Gabled gateway with coloured sidelights and five enamel petals.
  for (const side of [-1,1]) {
    box(side*39, 55, 58, 8, 77, 9, russet);
    box(side*39, 24, 58, 13, 15, 14, cream);
    box(side*30, 90, 59, 35, 24, 8, russet);
    box(side*35, 90, 64, 9, 18, 4, side<0 ? hues[1] : butter);
    box(side*44, 90, 64, 7, 18, 4, side<0 ? hues[0] : red);
    box(side*17, 107, 59, 44, 7, 13, russet, -side*.48);
    box(side*26, 74, 59, 3, 18, 3, cocoa);
    bead(side*26, 64, 59, 14, 19, 14, red);
    box(side*26, 55, 59, 7, 4, 7, butter);
  }
  box(0, 91, 60, 57, 28, 11, cream);
  bead(0, 100, 60, 49, 27, 11, cream);
  box(0, 78, 60, 97, 6, 12, russet);
  for(let j=-2; j<=2; j++){
    const x=j*8, y=95-Math.abs(j)*2;
    bead(x,y,67,7,14,5,hues[j+2],-j*.43);
    bead(x*1.35,y+9,67,4,4,4,hues[j+2]);
  }
  // Trolley and wheels on one side of the entrance.
  box(-61,24,104,35,10,12,sea);
  for(const x of [-72,-50]) bead(x,21,110,10,10,5,cocoa);
  box(-79,33,104,4,24,4,sea,.24);
  for(const x of [-71,-61,-51]) bead(x,32,104,10,10,12,butter);
}
