import type { BufferGeometry } from "three";
import type { MarkerRecord } from "./meshes";

// A vertical point query on the rendered road triangles. No centreline
// snapping, map matching, lane assumptions or extra network lookups.
// Build the index lazily: static and bus-free scenes never need it.
export function roadSurface(roads: BufferGeometry) {
  const p = roads.getAttribute("position").array;
  const cell = 80;
  const key = (x:number,z:number) => x*65536+z;
  const grid = new Map<number,number[]>();
  function index() {
    for (let i=0; i<p.length; i+=9) {
      const x0=Math.floor(Math.min(p[i],p[i+3],p[i+6])/cell);
      const x1=Math.floor(Math.max(p[i],p[i+3],p[i+6])/cell);
      const z0=Math.floor(Math.min(p[i+2],p[i+5],p[i+8])/cell);
      const z1=Math.floor(Math.max(p[i+2],p[i+5],p[i+8])/cell);
      for(let x=x0;x<=x1;x++) for(let z=z0;z<=z1;z++){
        const k=key(x,z);
        const list=grid.get(k);
        if (list) list.push(i);
        else grid.set(k,[i]);
      }
    }
  }
  let ready=false;
  return (x:number,z:number,terrain:number) => {
    if (!ready) { index(); ready=true; }
    const faces=grid.get(key(Math.floor(x/cell),Math.floor(z/cell)));
    if (!faces) return terrain;
    // At a crossing keep the model above the visible upper face. This
    // is visual clearance only, not evidence of which deck a bus uses.
    let y=terrain;
    for (const i of faces) {
      const ax=p[i], az=p[i+2], bx=p[i+3]-ax, bz=p[i+5]-az;
      const cx=p[i+6]-ax, cz=p[i+8]-az, det=bx*cz-bz*cx;
      if (!det) continue;
      const u=((x-ax)*cz-(z-az)*cx)/det;
      if (u<0 || u>1) continue;
      const v=((z-az)*bx-(x-ax)*bz)/det;
      if (v<0 || u+v>1) continue;
      y=Math.max(y,p[i+1]+u*(p[i+4]-p[i+1])+v*(p[i+7]-p[i+1]));
    }
    return y;
  };
}

export function groundBuses(records: MarkerRecord[], scale:number, mobile:boolean,
  surface?: ReturnType<typeof roadSurface>) {
  // Both vehicle moulds have axles at −6.2 and tyre radius 3.3. Keep
  // wheels just above the +0.35 traffic paint at all display scales.
  const lift=9.5*(mobile ? 44/30 : 1)*scale + .4;
  for(const {x,y,z,props} of records) props.drawY=(surface ? surface(x,z,y) : y)+lift;
}
