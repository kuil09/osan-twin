// Local 3D artwork for the service directory and the compact Osan Twin mark.
// Run node scripts/render-station-icons.mjs --services. Orthographic, no map tiles.
export function serviceIcons({T,mesh,box,disk,bar}) {
  const teal=0x057e87, sea=0x065063, deep=0x17364a, blue=0x137eb8, peach=0xf78842;
  const red=0xea5330, sun=0xffc02e, white=0xfff5d9, paper=0xfffcf2, sky=0x87dfe9;
  const leaf=0x66b673, ink=0x163248, wood=0xa85331;
  const bead=(x,y,z,r,c)=>mesh(new T.SphereGeometry(r,36,26),x,y,z,c);
  const ring=(x,y,z,r,t,c)=>mesh(new T.TorusGeometry(r,t,12,48),x,y,z,c);
  const base=(w,d,c)=>box(0,-.08,0,w,.3,d,.14,c);
  function logo(){
    // Two rooflines and a shared threshold. Keep the silhouette at 16px.
    box(0,.13,0,3.44,.56,2.1,.27,sea);
    for(const [x,y,c,roof] of [[-.69,1.31,0xffb531,red],[.68,1.77,0x13adb1,sea]]){
      box(x,y/2+.12,0,1.34,y,1.39,.24,c);
      for(const k of [-1,1])bar(x+k*.41,y+.36,0,1.27,.39,1.79,roof,-k*.68);
      box(x,.65,.69,.49,.91,.31,.15,deep);
      if(x>0)box(x,1.5,.67,.52,.44,.31,.14,white);
    }
    bar(0,.25,.93,2.27,.28,.44,white);
  }
  function village(){
    logo();
    // A small public square, street trees and the turquoise village bus.
    box(0,-.34,0,5.9,.73,4.95,.36,teal);
    box(0,-.12,0,5.84,.49,4.88,.24,0x99cc75);
    box(0,.118,1.66,5.75,.09,1.19,.045,0x607787);
    for(let i=-3;i<=3;i++)bar(i*.79,.17,1.97,.41,.025,.083,white);
    for(let i=0;i<4;i++)bar(-1.86,.17,1.19+i*.19,.71,.025,.111,paper);
    for(const [x,z,h,c] of [[-2.08,-1.27,1.43,leaf],[-2.36,-.37,.85,teal],[1.86,-1.37,1.67,teal],[2.31,-.64,1.12,leaf],[2.27,.21,.68,sun],[-1.13,-1.56,1.56,0x79ae51]]) {
      bar(x,h*.38,z,.17,h*.8,.17,wood);
      bead(x,h*.83,z,.29+h*.115,c).scale.y=1.31;
    }
    box(.39,.63,1.56,1.91,.79,.69,.17,teal);
    box(.39,.81,1.56,1.96,.41,.73,.1,white);
    for(let i=0;i<5;i++)box(-.33+i*.36,.8,1.92,.29,.31,.08,.04,deep);
    for(const k of [-1,1]) {
      box(.39+k*.94,.79,1.56,.1,.34,.54,.05,deep);
      disk(.39+k*.63,.357,1.868,.202,.146,ink);
      disk(.39+k*.63,.357,1.94,.102,.06,paper);
    }
    box(.39,1.04,1.56,1.92,.145,.7,.07,sun);
    box(.46,1.124,1.55,.59,.09,.37,.045,white);
  }
  function kiosk(){
    base(2.7,1.65,sea);
    box(0,1.34,0,2.3,2.78,1.32,.22,teal);
    box(0,1.55,.28,2.22,2.57,1.05,.23,white);
    box(0,1.96,.82,1.89,1.22,.25,.16,deep);
    box(0,1.95,.93,1.58,.89,.13,.1,sky);
    bar(.17,2.05,1,.85,.13,.1,paper);
    bar(.05,1.79,1,.6,.12,.1,teal);
    disk(-.52,1.95,1,.14,.09,sun);
    bar(0,1.07,.87,1.66,.25,.2,deep);
    box(-.12,.81,1.1,1.04,.11,.87,.05,paper).rotation.x=.7;
    bar(.77,.56,.83,.32,.33,.22,peach);
    bar(0,2.88,-.1,1.49,.22,1.06,sun);
  }
  function shelter(){
    base(3.34,2.15,deep);
    box(0,1.03,-.28,3.08,2.16,1.52,.38,0xe3cc9e);
    box(0,1.01,.49,2.46,2.01,.33,.18,teal);
    box(0,.7,.69,1.75,1.36,.19,.09,deep);
    for(let i=0;i<3;i++)bar(0,.18+i*.2,1.28-i*.21,1.74,.25,.48,i===1?0xc3a781:white);
    bar(.12,1.7,.72,1.22,.18,.13,paper);
    for(const k of [-1,1])bar(-.57,1.7+k*.12,.72,.47,.16,.14,paper,k*.72);
    for(const k of [-1,1])disk(1.36*k,1.46,.52,.155,.18,red);
    bar(0,2.1,-.12,3.32,.31,1.89,peach);
  }
  function charger(){
    base(3,1.74,ink);
    box(.67,1.28,-.19,1.26,2.59,1.02,.21,teal);
    box(.67,1.98,.2,.91,.71,.31,.15,deep);
    for(let i=0;i<3;i++)bar(.43+i*.24,1.99,.36,.16,.32,.13,0x8cfeb1);
    bar(.67,1.18,.33,.65,.18,.15,sun);
    const cable=new T.CatmullRomCurve3([[1.1,1.43,.13],[1.68,1.34,.03],[1.65,.42,.06],[1.32,.45,.07],[1.23,.83,.16]].map(p=>new T.Vector3(...p)));
    mesh(new T.TubeGeometry(cable,28,.086,10,false),0,0,0,ink);
    ring(-.78,.77,.7,.66,.12,deep);
    disk(-.78,.77,.7,.5,.11,sky);
    disk(-.78,.77,.79,.18,.18,teal);
    box(-.6,1.47,.38,1.4,.38,.84,.16,blue);
    box(-1.14,1.92,.36,.38,1.13,.86,.17,blue).rotation.z=.12;
    bar(-1.43,2.36,.39,.61,.18,.25,deep);
    bar(.12,.99,.48,.22,1.22,.27,white,.3);
    disk(.38,.32,.54,.27,.32,ink);
    disk(.38,.32,.74,.11,.13,white);
  }
  function flake(x,y,z,scale) {
    for(let i=0;i<6;i++){
      const a=i*Math.PI/3, u=Math.cos(a)*scale, v=Math.sin(a)*scale;
      bar(x+.48*u,y+.48*v,z,1.06*scale,.17*scale,.18*scale,paper,a);
      for(const k of [-1,1]){
        const b=a+k*.78;
        bar(x+.53*u+.16*Math.cos(b)*scale,y+.53*v+.16*Math.sin(b)*scale,z,.47*scale,.14*scale,.15*scale,paper,b);
      }
    }
  }
  function ice(){
    base(2.99,2.8,deep);
    for(let i=-1;i<=1;i++)bar(0,.105,i*.85,.16,.1,.48,sun);
    box(.26,1.11,-.46,.27,2.34,.36,.13,sea);
    disk(.26,1.95,-.53,1.53,.38,white);
    disk(.26,1.95,-.33,1.38,.19,blue);
    flake(.26,1.95,-.16,1.04);
    for(const [x,z,s] of [[-.98,.35,.44],[-.68,.4,.37],[1.1,-.22,.29]])bead(x,.21,z,s,paper);
  }
  function grit(){
    base(3,1.91,deep);
    box(0,.94,0,3.24,1.85,2,.22,peach);
    box(0,1.92,-.04,3.57,.46,2.37,.2,teal);
    bar(0,2.21,0,1.48,.28,.49,sea);
    for(const k of [-1,1])bar(1.29*k,.95,1.01,.19,1.26,.16,red);
    disk(0,.94,.96,.79,.23,blue);
    flake(0,.94,1.09,.65);
  }
  function yellow(){
    base(3.55,3.1,deep);
    for(let i=-2;i<=2;i++)bar(.66*i,.11,.69,.41,.14,1.42,white);
    box(0,.22,-.79,3.47,.35,1.44,.14,sun);
    box(0,.99,-1.36,3.46,1.88,.4,.2,sun);
    for(const [x,s,c] of [[-.58,1,teal],[.48,.84,red]]){
      for(const k of [-1,1])bar(x+.16*k,.6,-.57,.23,.63,.31,ink,k*.18);
      bar(x,1.04,-.55,.82,.89*s,.65,c);
      bead(x,1.11+.6*s,-.55,.47*s,0xffb87f);
      bead(x,1.29+.6*s,-.64,.46*s,wood).scale.y=.68;
    }
  }
  function care(){
    base(3.08,1.96,sea);
    box(0,.96,0,2.78,1.93,1.64,.2,white);
    for(const k of [-1,1]){
      bar(k*.77,2.1,0,2.08,.43,2.07,red,-k*.56);
      box(k*.96,.9,.81,.57,.82,.23,.115,teal);
    }
    box(0,.59,.86,.71,1.19,.17,.085,blue);
    disk(.21,.6,.98,.09,.13,sun);
    for(const k of [-1,1]){
      const heart=bead(k*.18,1.75,.86,.31,0xef3753);
      heart.scale.y=1.54; heart.rotation.z=-k*.72;
    }
    bead(-1.23,.36,1.03,.39,leaf);
    bead(-.87,.24,1.08,.29,teal);
  }
  function inspection(){
    for(const k of [-1,1])for(const z of [-.86,1.02])box(k*1.06,.47,z,.47,.88,.73,.22,ink);
    box(0,.96,0,2.74,1,2.97,.37,red);
    box(0,1.47,-.25,2.43,1.65,1.91,.5,peach);
    box(0,1.72,.59,2.1,.82,.34,.17,deep).rotation.x=-.38;
    bar(0,.69,1.44,2.59,.28,.33,white);
    for(const k of [-1,1]){
      disk(.91*k,1.11,1.44,.22,.18,white);
      bar(1.32*k,1.52,.43,.49,.33,.36,red);
    }
    bar(0,1.01,1.46,1,.22,.17,deep);
    disk(.96,2.13,.89,.83,.27,teal);
    bar(.7,2.06,1.04,.59,.19,.14,paper,-.8);
    bar(1.1,2.16,1.04,.83,.19,.14,paper,.81);
  }
  return [["logo",logo,.27,.34],["village",village,.43,.53],["kiosk",kiosk,.43,.34],["shelter",shelter,.38,.43],
    ["charger",charger,.28,.35],["ice",ice,.32,.37],["grit",grit,.46,.4],
    ["yellow",yellow,-.39,.72],["care",care,.42,.31],["inspection",inspection,-.49,.46]];
}
