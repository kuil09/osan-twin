// Offline scene for /market/osaek. See render-osaek-clay.py for the bake command.
// All ground coordinates are in the 400 × 480 guide. The roofs illustrate
// blocks, not a number of businesses or their entrances.
import { writeFileSync } from "node:fs";
import * as T from "three";
import { PLYExporter } from "three/addons/exporters/PLYExporter.js";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";
import { marketStalls } from "../src/lib/map/osaek.ts";
import { busGeometry, facilityGeometry } from "../src/lib/map/miniatures.ts";
import layout from "../src/lib/map/osaek-layout.json" with {type:"json"};

const {ground:[mapWidth,mapHeight],paths:routes}=layout;
const elevation = layout.elevation*Math.PI/180;
const depth = 1/Math.sin(elevation);
const scene = new T.Group();
scene.rotation.x = Math.PI/2; // Three's Y-up to Blender's Z-up
const palette = new Map();
const clay = new T.MeshStandardMaterial({vertexColors:true});
const butter=0xffbf31, tomato=0xe75335, cream=0xffedc1, milk=0xfff7dc, teal=0x197b75,
  wood=0x965136, bark=0x6f402d, glass=0x28536b, ice=0x85d7db, rim=0xcd8a59,
  orange=0xfe8b2e, leaf=0x5ba855, pear=0xacc64b, pine=0x237452;
const sides = [-1,1];

function group(x,y,height=0,yaw=0) {
  const g=new T.Group();
  g.position.set(x-mapWidth/2,height,(y-mapHeight/2)*depth);
  g.rotation.y=yaw;
  scene.add(g);
  return g;
}
function part(parent, geometry, x=0,y=0,z=0) {
  const m=new T.Mesh(geometry,clay);
  m.position.set(x,y,z);
  parent.add(m);
  return m;
}
// Share the small clay moulds. Only the exported mesh contains expanded pieces.
function mold(key, color, make) {
  const id=[key,color].join("/");
  if (!palette.has(id)) {
    const geo=make(), tint=new T.Color(color);
    const data=new T.BufferAttribute(new Float32Array(geo.attributes.position.count*3),3);
    for(let i=0;i<data.count;i++)data.setXYZ(i,tint.r,tint.g,tint.b);
    palette.set(id,geo.setAttribute("color",data));
  }
  return palette.get(id);
}
function box(g,x,y,z,w,h,d,color,r=.55,pitch=0,yaw=0,roll=0) {
  const geo=mold([w,h,d,r],color,()=>r ? new RoundedBoxGeometry(w,h,d,1,r) : new T.BoxGeometry(w,h,d));
  const m=part(g,geo,x,y,z);
  m.rotation.set(pitch,yaw,roll);
  return m;
}
function bead(g,x,y,z,w,h,d,color,roll=0) {
  const geo=mold("sphere",color,()=>new T.SphereGeometry(.5,12,8));
  const m=part(g,geo,x,y,z);
  m.scale.set(w,h,d);
  m.rotation.z=roll;
  return m;
}
function slab(x,y,w,d,top,h,color,r=1) {
  const g=group(x,y);
  const thickness=Math.max(h,Math.min(2*r,w,d*depth));
  box(g,0,top-h/2,0,w,thickness,d*depth,color,r).scale.y=h/thickness;
  return g;
}

// The five lanes are raised ribbons with rounded pavers, daylight between
// the houses and real contact shadows. Junctions keep one unbroken surface.
function streets() {
  slab(200,240,900,830,-.92,4,0xbdcb8d);
  slab(208,242,320,404,-.66,1,0xe0bd87);
  // Chamfered blocks make a soft pavement rim at each alley.
  for(const [x1,y1,x2,y2] of [[59,50,105,108],[123,50,168,108],[186,50,231,108],[249,50,357,108],
    [59,124,105,202],[123,124,231,202],[249,124,357,202],[59,218,105,294],[123,218,231,294],
    [249,218,357,294],[59,310,105,434],[123,310,231,434],[249,310,357,434]]) {
    const w=x2-x1,d=y2-y1;
    slab(x1+w/2,y1+d/2,w,d,-.23,.88,0xfce2ae,6);
  }
  for (const x of [48,368]) {
    slab(x,240,25,810,-.56,1.4,0xf9ebc1);
    slab(x,240,18.4,810,-.39,.98,0x79878a);
    for(let y=-120;y<640;y+=10) {
      if(Math.min(...[40,444,116,210,302].map(row=>Math.abs(y-row)))<9)continue;
      slab(x,y,1.1,5.6,-.28,.24,milk);
    }
  }
  for (const y of [40,444]) {
    for(const [x,w] of [[-107,292],[208,302],[523,292]])slab(x,y,w,21,-.58,1.1,0xf9ebc1);
    slab(200,y,842,15,-.34,.9,0x79878a);
    for(let x=-204;x<618;x+=13) {
      if(Math.min(...[48,114,177,240,368].map(column=>Math.abs(x-column)))>10)
        slab(x,y,6.7,1,-.22,.22,milk);
    }
    for (const x of [114,240,348]) for(let i=-2;i<=2;i++)slab(x+i*2.8,y,1.57,9,-.17,.3,milk);
  }
  for (const y of [116,210,302,426]) for (const x of [48,368])
    for(let i=-2;i<=2;i++)slab(x,y+i*2,13,1.06,-.19,.3,milk);
  for(const y of [353,396])slab(145,y,177,4,-.095,.82,0xe2b579);
  const lines=Object.values(routes).flatMap(({color,segments})=>segments.map(s=>({color,s})));
  for(const [i,{color,s:[x,y,a,b]}] of lines.entries()) {
    const upright=x===a;
    const length=Math.hypot(x-a,y-b);
    const ribbon=(width,extra,top,h,paint)=>slab((x+a)/2,(y+b)/2,
      upright?width:length+extra,upright?length+extra:width*.81,top,h,paint,1.4);
    const level=.45+i*.086;
    ribbon(19,-12,-.21+i*.013,.92,0xffefcb);
    ribbon(13.4,-14,level,1.45,color);
    const step=upright ? 7.15 : 8.6;
    for(let n=12;n<length-10;n+=step) {
      const px=x+(a-x)*n/length,py=y+(b-y)*n/length;
      if(lines.some(({s:[u,v,c,d]})=> (c===u)!==upright &&
        px>=Math.min(u,c)-7 && px<=Math.max(u,c)+7 && py>=Math.min(v,d)-6 && py<=Math.max(v,d)+6))continue;
      const g=group(px,py);
      box(g,0,level+.05,0,upright?1.8:4.22,1.4,upright?4.84:1.85,milk,.69).scale.y=.55;
    }
  }
}

// Place exactly the same arcade and dial-and-flag school as CityMap.
// The foreshortened arcade leaves room for the walking routes on all sides.
function landmarks() {
  const hall=group(177,180,.46);
  hall.scale.set(.547,.402,.198*depth);
  marketStalls((x,y,z,w,h,d,c,roll=0,yaw=0,pitch=0)=>
    box(hall,x,y,z,w,h,d,c,Math.min(3.2,Math.min(w,h,d)*.28),pitch,yaw,roll),
    (x,y,z,w,h,d,c,roll=0,yaw=0,pitch=0)=>{
      bead(hall,x,y,z,w,h,d,c).rotation.set(pitch,yaw,roll);
    });
  // Orange pavers run under the covered branch into the arcade.
  box(hall,0,18.61,1,23,1.7,221,0xf6aa52,.78);
  for(let i=0;i<6;i++)box(hall,0,19.36,14+i*17,3.4,1.35,7.68,milk,.67);
  const school=group(301,376,.3);
  part(school,facilityGeometry("school",false)).scale.set(39,36,36);
  for (const y of [146,269]) {
    const stop=group(y===146?29:64,y===146?149:270,.18);
    part(stop,facilityGeometry("stop",false)).scale.setScalar(8.7);
  }
}


// A produce box, stacked fruit and the little leaf on top. Small parts are
// grouped into a single silhouette at overview scale and resolve at high zoom.
function basket(g,x,z,tint,small=false) {
  const b=new T.Group();
  b.position.set(x,0,z);
  if(small)b.scale.setScalar(.82);
  g.add(b);
  box(b,0,1.9,0,8,3.8,6,bark,.72);
  for(const y of [1.25,3.05])box(b,0,y,0,8.35,1.18,6.36,rim,.32);
  for(const s of sides) for(const k of sides)bead(b,1.86*s,4.44,1.36*k,3.6,3.62,3.46,tint);
  bead(b,.28,5.94,.13,3.62,3.82,3.58,tint);
  bead(b,1.3,7.58,0,2.95,1.1,1.48,pine,.48);
}
function fruit(g,x,y,z,tint) {
  bead(g,x,y,z,6.5,5.76,5.6,tint);
  box(g,x,y+3,z,.8,2.35,.89,bark,.3,0,0,-.2);
  bead(g,x+1.84,y+3.47,z,4.22,1.7,2.1,leaf,.42);
}
// A few lane motifs, not tenant-level business markers.
function counter(g,goods) {
  box(g,0,2.21,4.51,18,4.56,6.05,wood,.98);
  box(g,0,4.45,4.51,19.36,1.24,7.11,rim,.58);
  for(const side of sides) {
    if(goods==="cloth") {
      const shades=side<0?[teal,butter,tomato]:[0x8872b8,0x6bb3c4,milk];
      for(const [n,color] of shades.entries()){
        const dx=side*4.34+.3*n;
        box(g,dx,5.64+1.3*n,4.7,7.85,1.75,4.96,color,.83,0,.04*n*side);
        box(g,dx+side*1.41,5.98+1.31*n,4.84,1.12,1.36,5.26,cream,.47);
      }
    }else if(goods==="jars") {
      const jar=side===1?0x753d27:0xaa5b3e;
      bead(g,side*4,7.32,4.84,6.9,6.1,6.53,jar);
      bead(g,side*4,9.79,4.84,6.13,1.79,5.95,0x533631);
      bead(g,side*4,10.65,4.84,2.92,1.28,2.78,jar);
      box(g,side*4,7.3,8,2.42,2.42,.4,butter,.2,0,0,.78);
    }else{
      box(g,side*4.37,5.34,4.52,8.53,1.92,6.41,butter,.92);
      for(const [i,color] of [milk,0xffb095,0x99c764].entries())
        box(g,side*4.37+(i-1)*2.38,6.61,4.5,2.46,2.43,5.54,color,1.2);
    }
  }
}
function shop(x,row,w,tint,produce,style=0,yaw=0) {
  const g=group(x,row,.07,yaw+(x<113?.15:x>250?-.12:.09));
  const d=style===2?16:13, h=style===2?21:style===1?17:17.6;
  // Leave a little breathing room for the different storefronts.
  g.scale.x=.935;
  box(g,0,.62,-d/2+1,w+1.2,1.85,d+7,0xe2a863,.91);
  box(g,0,h/2,-d/2,w-1,h,d,style===1?0xf4b671:cream,1.53);
  box(g,0,7.91,0,w-4,13.45,1.4,wood,.68);
  box(g,0,7.95,.54,w-6,11.64,1.52,glass,.78);
  for(const s of sides) {
    box(g,s*w*.43,8.62,.72,1.56,15.6,1.88,wood,.75);
    box(g,s*w*.15,8,1.32,.94,11.65,1,0xe19a4b,.4);
  }
  box(g,-w*.21,11.96,1.38,w*.26,1.44,.43,ice,.15);
  const cap=h+1;
  box(g,0,h,-d/2,w+1.4,2.42,d+1.85,tint,1.1);
  if(style===1){
    // Low gable with individual rolled clay tiles.
    for(const s of sides) {
      box(g,0,cap+1,-d/2+s*d*.25,w+1.2,2.75,d*.59,tint,1.3,s*.34);
      for(let i=-2;i<=2;i++)box(g,i*w*.18,cap+2.24,-d/2+s*d*.25,1.6,1.43,d*.59,0xc95435,.68,s*.34);
    }
    box(g,0,cap+3.8,-d/2,w+1,2.23,3,tint,1.05);
  }else{
    box(g,0,cap+.35,-d*.58,w-2.8,1.95,d-3.6,style===2?milk:cream,.96);
    if (style===2) {
      box(g,0,cap+1.4,-d*.5,w*.83,1.7,10,tint,.8);
      fruit(g,-2.3,cap+4.45,-d*.5,tomato);
      fruit(g,2.52,cap+4.81,-d*.5,orange);
    }else {
      for(const s of sides)box(g,s*w*.24,cap+1.39,-d*.59,w*.36,.96,7,0xffd595,.43);
    }
  }
  // Covered apron with a distinct scallop for each stripe.
  const stripes=style===1 || w>34 ? 7 : 5;
  const u=(w+.5)/stripes;
  for(let i=0;i<stripes;i++) {
    const shade=i%2===1?milk:tint;
    const dx=u*(i-(stripes-1)*.5);
    box(g,dx,h-.95,1.86,u+.16,2.43,8.4,shade,1.2,.47);
    bead(g,dx,h-2.98,5.06,u+.1,3.85,2.74,shade);
  }
  if(typeof produce==="string") {
    counter(g,produce);
  }else if(produce) {
    for(const s of sides)basket(g,s*4.31,6.24,s<0?produce:produce===leaf?tomato:pear,w<26);
  }else{
    box(g,0,1.54,2.8,11.6,1.94,3.3,cream,.7);
    for(const s of sides)box(g,s*w*.32,5.33,2.12,w*.16,7,1.88,0x65a5ac,.47);
    bead(g,-1.3,5,1.86,1.31,1.31,1.28,butter);
  }
}
function parasol(x,y,c,small=false) {
  const g=group(x,y,.13,.18);
  if(small)g.scale.setScalar(.76);
  box(g,0,6,0,1.62,12,1.62,wood,.67);
  box(g,0,2,0,17,3.35,11,rim,1.49);
  for(let i=0;i<8;i++) {
    const a=i*Math.PI/4;
    const m=bead(g,Math.sin(a)*5.15,12.34,Math.cos(a)*5.15,8.38,4.1,11.6,i%2?cream:c);
    m.rotation.set(.42,a,0,"YXZ");
  }
  bead(g,0,14.62,0,7.06,3.96,7.06,c);
  bead(g,0,16.71,0,3.1,2.54,3.1,butter);
  basket(g,-3.6,5.84,tomato,true);
  basket(g,3.6,6.13,orange,true);
}
function stalls(){
  const blue=0x3994ac, pink=0xeb7156, violet=0x9068af, green=0x4a9954;
  // Slightly vary the fronts facing each street so the stalls read as clusters.
  shop(80,89,32,tomato,"jars",1,-.08);
  shop(144,92,31,teal,"jars",0,.05);
  shop(207,91,32,orange,tomato,2,-.02);
  shop(81,156,31,blue,"cloth",0,.09);
  shop(81,191,35,orange,tomato,2,-.048);
  shop(82,247,32,tomato,"cloth",1);
  shop(90,282,25,teal,0,0,-.09);
  shop(146,251,31,pink,"cloth",1,-.06);
  shop(215,254,24,leaf,orange,2);
  shop(214,285,25,blue,0);
  // The east side trades in fruit, produce and everyday goods.
  shop(271,155,30,tomato,"jars",1,.045);
  shop(305,155,29,blue,pear);
  shop(337,158,31,teal,tomato,2,-.08);
  shop(280,190,39,green,orange,2);
  parasol(315,192,tomato);
  shop(344,191,24,orange,0,1);
  shop(272,247,31,teal,leaf,0,.02);
  shop(305,249,29,pink,0,1);
  shop(336,246,29,butter,0,0,-.03);
  parasol(269,281,orange);
  shop(300,285,33,tomato,"jars",0,.07);
  shop(339,285,32,blue,pear,2,-.05);
  // The south blocks are separated by two service alleys.
  shop(81,343,34,green,"rice",0,.08);
  shop(82,383,35,pink,0,1,-.04);
  shop(79,425,30,blue,orange,2);
  shop(146,343,33,teal,"jars");
  shop(182,342,32,tomato,0,1,.02);
  shop(215,345,26,butter,"rice");
  shop(145,383,29,violet,"cloth",0,.06);
  shop(212,382,29,orange,leaf,1);
  shop(150,424,38,tomato,"cloth",1,-.03);
  shop(186,423,31,green,tomato,2);
  parasol(217,421,pink);
  parasol(174,375,teal);
}
function tree(x,y,height,tone=pine,yaw=0) {
  const t=group(x,y,-.67,yaw);
  t.scale.setScalar(height/22);
  box(t,0,6,0,3.32,12.5,3,bark,1.5);
  box(t,2.44,8.22,-.12,1.96,7,2,wood,.98,0,0,-.72);
  bead(t,-2.5,14.7,-1.4,13.78,17.26,13.1,tone,.12);
  bead(t,4.45,12.64,1.59,10.44,13.64,10.74,tone===pine?0x31925e:0x72b343,-.37);
  bead(t,-4.41,10.77,2.16,9.54,11.13,8.64,tone,.21);
  bead(t,-4.4,19.65,3.09,3.4,2.2,4.13,tone===pine?leaf:pear,-.34);
}
function hedge(x,y,len) {
  const g=group(x,y);
  box(g,0,1.1,0,len,2.5,5.6,rim,1.04);
  const n=Math.round(len/4.84);
  for(let i=0;i<n;i++)bead(g,(i-(n-1)/2)*len/n,3.7,0,6.8,6+(i*7)%4,6.9,i%2?leaf:pine);
}
function car(x,y,hue,yaw=0) {
  const g=group(x,y,.12,yaw);
  box(g,0,3,0,9.4,4.2,17.4,hue,1.8);
  box(g,0,5.02,-.74,8,4,10.9,glass,1.95);
  box(g,0,6.73,-1,7.93,1.74,7.3,hue,.85);
  for(const s of sides) {
    box(g,2.94*s,3.22,8.32,2.67,1.4,.85,milk,.41);
    for(const a of sides)box(g,s*4.21,1.65,a*4.85,1.54,3.3,3.42,glass,.78);
  }
}
function park(x,y) {
  slab(x,y,61,33,.03,1.65,0xffebb5,5);
  slab(x,y,57.6,30.3,.29,.93,0x6d889b,4);
  for(let i=-2;i<=2;i++)slab(x+i*12.6,y-1,.87,20,.45,.29,milk);
  for(const s of sides)slab(x+s*17,y-11,11,.97,.42,.32,milk);
  car(x-18.9,y+1,milk,.04);
  car(x-6.3,y-.5,tomato);
  car(x+18.9,y,butter,-.03);
  hedge(x+5,y+14,18);
}
function landscape(){
  park(289,73);
  park(161,275);
  // Visitor centre across the yellow street from the fruit stands.
  const info=group(304,329,.13);
  box(info,0,6.3,-5,51,13,11,cream,1.52);
  box(info,0,13.4,-5,55,3.5,14.3,teal,1.6);
  box(info,0,15.25,-6,47,2,11.34,0x52b6ab,.92);
  box(info,0,4.68,.71,11,9.68,2,glass,.76);
  box(info,0,4.52,1.79,.9,9.25,.6,milk,.28);
  for(const s of sides)for(const j of [10.4,18.1])box(info,j*s,6.47,1,5.81,5.52,1.63,ice,.82);
  box(info,0,10.51,1.44,15,2.46,5,butter,.98);
  slab(304,328,69,9,-.02,.79,0x95bc5d);
  slab(302,384,104,85,-.08,1.34,0xaac96b,9);
  // The playground and planting frame the school without crossing the lane.
  slab(302,412,71,23,.13,1.31,0xe3ae69,5);
  for(const y of [403,421])slab(302,y,61,.64,.26,.24,cream);
  for(const x of [271,302,333])slab(x,412,.74,18,.26,.24,cream);
  for(const x of [271,333]){
    const g=group(x,412,.2,Math.PI/2);
    for(const side of sides)box(g,side*5,2.2,0,.8,4.6,.84,milk,.28);
    box(g,0,4.54,0,10.6,.9,.9,milk,.29);
  }
  const ring=new T.TorusGeometry(5.15,.38,5,25).rotateX(Math.PI/2);
  part(group(302,412,.26),mold("centre",cream,()=>ring));
  hedge(284,426,31);
  hedge(328,425,20);
  hedge(303,100,26);
  for(const [x,y,h,c] of [[338,73,29],[347,88,19,pear],[260,105,17,leaf],[265,330,20],
    [344,332,23,leaf],[260,361,18,leaf],[344,378,17],[340,404,16,pear],
    [260,420,24],[348,425,22,leaf],[131,99,13,pine],[98,163,11],[196,237,13,pear],
    [129,288,11,leaf],[187,387,13,leaf],[135,364,14,leaf],[65,391,14],[320,266,12,leaf]])tree(x,y,h,c,x);
  parasol(340,103,teal,true);
  parasol(185,245,tomato,true);
}

// Quiet blocks outside the market. The low, ochre houses and trees echo
// the city layer; desaturated paint keeps them separate from the five routes.
const lots=[];
function house(x,y,w,h,n,yaw) {
  const g=group(x,y,-.66,yaw);
  lots.push([x,y,w/2+5.2,11.42]);
  const wall=[0xddae7e,0xe2bd96,0xf0cb8f,0xefbe86,0xe6b390][n%5];
  const roof=[0xd89469,0xd38664,0xa2b5af,0xd5ab80,0xd98f63][n%5];
  box(g,0,h*.5,0,w,h,18,wall,1.81);
  box(g,0,h,0,w+1.3,2.79,19.34,roof,1.1);
  box(g,0,h+1.26,0,w-2,1.23,16,roof,.56);
  if(n%3===1) {
    box(g,w*.17,h+2.5,-2.1,w*.38,2.4,9,wall,.88);
    box(g,w*.17,h+3.6,-2.1,w*.42,1.35,9.7,roof,.65);
  }
  for(let i=0;i<Math.floor(w/5);i++){
    const u=(i-(Math.floor(w/5)-1)/2)*4.91;
    for(let j=3;j<h-2;j+=5.7)box(g,u,j,9.05,3,3.4,.85,0x7e979b,.41);
  }
}
function town() {
  // Plant only along open verges; never put a trunk through a roof.
  const grove=[];
  // Place the two approaches in the same visual language as the city.
  for(const s of sides) {
    const edge=s<0?48:368;
    slab(edge+s*71,240,5.1,553,-.63,.78,0xf0e3bf);
    for(let i=-1;i<10;i++) {
      if(i===0)continue;
      const y=i*57-3;
      const x=edge+s*(35+(i*11)%13);
      slab(edge+s*83,y,139,4.8,-.66,1,0xefe4c9);
      for(const k of [0,1]) {
        if(i<0 || i===7&&k || (s===-1 && ((i===2 && k) || (i===3 && !k))))continue;
        const dx=k?7:-9;
        house(x+s*dx,y+18+24*k,25+(i*3+k)%8,11+(i*13+k*3)%9,i+3*k+s,(k?-.13:.06)*s);
      }
      house(edge+s*91,y+22,28,16,i+3,.08*s);
      if(i%2===0 && i>0)grove.push([edge+s*101,y+46,24,leaf]);
    }
  }
  for(const s of sides)for(let i=0;i<8;i++) {
    const y=s<0?15:477;
    house(76+i*37,y+(i*47)%11,26+i%4,11+i%5,1+i,.12*Math.sin(i+12));
    if(i%2===1)grove.push([59+i*37,y+4,16+i,i%4===1?pine:leaf]);
  }
  grove.push([25,74,25],[11,88,17,leaf],[26,109,16,pear],[22,167,20],
    [19,210,26,leaf],[29,241,14,pear],[15,285,26],[33,314,14,leaf],[18,365,23,leaf],
    [24,399,24],[31,410,18,pear],[390,65,17,pear],[399,92,26,pine],[388,145,17,leaf],
    [398,204,26],[390,238,21,leaf],[410,271,25,pear],[389,299,17],[390,349,28,leaf],
    [396,420,26],[98,465,22],[146,467,17,leaf],[310,465,17],[269,28,11,leaf],
    [318,24,22],[199,24,18,leaf],[-42,348,23],[436,55,26],[431,105,17,pear]);
  // Overscan. At a wide aspect ratio use quieter rows of the same town
  // rather than stretching the clock faces and arched roof.
  for(const s of sides) {
    const edge=s<0?48:368;
    for(const i of [1,2])slab(edge+s*(64+73*i),240,4.4,680,-.61,.76,0xeee1b9);
    for(let i=0;i<7;i++) {
      const y=66+i*56;
      slab(edge+s*188,y+30,110,4.5,-.65,.75,0xf2e3c5);
      house(edge+s*164,y+4,31,13+(i%3)*6,2+i,-.07);
      house(edge+s*186,y+17,25,10+i%4,3+i,.08);
      grove.push([edge+s*120,y+4,26,leaf],[edge+s*152,y+25,16,pine]);
    }
    const row=s<0?3:484;
    for(let j=0;j<3;j++) {
      const y=row+s*(12+j*47);
      slab(200,y,813,4.52,-.65,.75,0xf3e3c3);
      for(let i=0;i<15;i++){
        const x=-162+i*52+s*(j%2)*20;
        if(Math.min(Math.abs(x-48),Math.abs(x-368))<30)continue;
        house(x,y+22*s,27+(i%4)*3,14+i%8,i+j,.08*Math.cos(i+j));
        if(i%2===0)grove.push([x+21,y+20*s,18+j,leaf]);
      }
    }
  }
  for(const [x,y,h,c] of grove) {
    for(const [dx,dy] of [[0,0],[8,0],[-8,0],[0,10],[0,-10],[15,0],[-15,0],[-7,9],[7,9]]) {
      if(lots.some(([a,b,w,d])=>Math.abs(x+dx-a)<w && Math.abs(y+dy-b)<d))continue;
      if(Math.min(Math.abs(x+dx-48),Math.abs(x+dx-368))<15 ||
         Math.min(Math.abs(y+dy-40),Math.abs(y+dy-444))<11)continue;
      tree(x+dx,y+dy,h,c,y);
      lots.push([x+dx,y+dy,9,9]);
      break;
    }
  }
  car(43,81,milk,Math.PI);
  car(372,163,0xfea93c);
  car(364,373,teal,Math.PI);
  car(86,448,0xe98550,Math.PI/2);
  const bus=part(group(52.2,249,4.54,-Math.PI/2),busGeometry(0x329b78,false,true));
  bus.scale.setScalar(.49);
}


streets();
landmarks();
stalls();
landscape();
town();
scene.updateMatrixWorld(true);
const ply = new PLYExporter().parse(scene,null,{binary:true,littleEndian:true,excludeAttributes:["uv"]});
writeFileSync(process.argv[2],new Uint8Array(ply));
