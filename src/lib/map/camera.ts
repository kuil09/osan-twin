import type { PerspectiveCamera, Vector3 } from "three";
import { sampleTerrain, type Projector, type TerrainGrid } from "./project";

type Orbit = { theta: number; phi: number; radius: number };

// Use the same height as the map markers. Clamp to the nearest DEM edge in
// the pan margin so the camera doesn't drop when it crosses the slab edge.
export function placeMapCamera(
  camera: PerspectiveCamera, target: Vector3, orbit: Orbit,
  terrain: TerrainGrid | null, project: Projector | null,
) {
  const distance = orbit.radius * Math.sin(orbit.phi);
  const x = target.x + distance * Math.sin(orbit.theta);
  const z = target.z + distance * Math.cos(orbit.theta);
  let floor = -Infinity;
  if (terrain && project) {
    const { west, east, south, north } = terrain.bounds;
    const height = (px: number, pz: number) => {
      const [lon, lat] = project.lonLat(px, pz);
      return sampleTerrain(terrain, Math.min(east, Math.max(west, lon)), Math.min(north, Math.max(south, lat)))
        ?? terrain.elevation_stats_m.min;
    };
    target.y = height(target.x, target.z);
    floor = height(x, z) + 12;
  }
  camera.position.set(x, Math.max(floor, target.y + orbit.radius * Math.cos(orbit.phi)), z);
  camera.lookAt(target);
  camera.updateMatrixWorld();
}

// Only registered on the focusable canvas. Commit on every movement, even
// if the next user action is saving the location without any pointer event.
export function handleMapKey(
  event: KeyboardEvent, target: Vector3, orbit: Orbit,
  reset: () => void, commit: () => void,
) {
  if (event.altKey || event.metaKey || event.ctrlKey || event.defaultPrevented) return;
  const right = Number(event.key === "ArrowRight") - Number(event.key === "ArrowLeft");
  const forward = Number(event.key === "ArrowUp") - Number(event.key === "ArrowDown");
  if (!right && !forward && event.key !== "Home") return;
  event.preventDefault();
  if (event.key === "Home") reset();
  else {
    const step = Math.max(90, orbit.radius * .06);
    const sin = Math.sin(orbit.theta), cos = Math.cos(orbit.theta);
    target.x += step * (right * cos - forward * sin);
    target.z -= step * (right * sin + forward * cos);
  }
  commit();
}

// Frame a nearby pair of traffic cameras in the part of the map left by
// the player. Both labels retain their real world anchors. Use the current
// orbit so that selecting the reverse direction doesn't flip the map.
export function trafficCameraView(
  point: {x:number; z:number}, others: {x:number; z:number}[], orbit: Orbit,
  frame: {width:number; height:number; centerY:number; focal:number},
) {
  const nearest = others.map(p => ({x:p.x-point.x,z:p.z-point.z}))
    .map(p => ({...p, distance:Math.hypot(p.x,p.z)}))
    .filter(p => p.distance > 0 && p.distance < 2000)
    .sort((a,b) => a.distance-b.distance)[0];
  const spaceX = frame.width/2 - 72;
  const spaceY = Math.min(frame.centerY - 72, frame.height-frame.centerY - 18);
  if (!nearest || spaceX < 70 || spaceY < 22) return;
  const {theta,phi} = orbit;
  const side = Math.abs(nearest.x*Math.cos(theta) - nearest.z*Math.sin(theta))/2;
  const depth = Math.abs(nearest.x*Math.sin(theta) + nearest.z*Math.cos(theta))/2;
  // The closer end of the pair projects larger. Allow for ground relief,
  // the six-metre label lift and a finger-sized target at the panel edge.
  const radius = Math.max(orbit.radius, depth*Math.sin(phi) + frame.focal *
    Math.max(side/spaceX, (depth*Math.cos(phi)+16)/spaceY));
  if (radius > 5600) return;
  return {x:point.x+nearest.x/2, z:point.z+nearest.z/2, radius};
}

type Overlay = { left:number; top:number; right:number; bottom:number };

// The bouncing home marker is anchored at its foot. Find the nearest clear
// projection for that point, including the shadow and top of the jump.
export function homeViewOffset(width:number, height:number, panels:Overlay[]) {
  const side=33, above=88, below=6;
  const cx=width/2, cy=height/2;
  const xs=[cx,...panels.flatMap(box=>[box.left-side,box.right+side])];
  const ys=[cy,...panels.flatMap(box=>[box.top-below,box.bottom+above])];
  let best=Infinity, dx=0, dy=0;
  for(const x of xs) for(const y of ys) {
    if(x<side || x>width-side || y<above || y>height-below) continue;
    if(panels.some(box=>x+side>box.left && x-side<box.right && y+below>box.top && y-above<box.bottom)) continue;
    const distance=(x-cx)**2+(y-cy)**2;
    if(distance>=best) continue;
    best=distance;
    dx=cx-x;
    dy=cy-y;
    if(!distance) return {dx,dy};
  }
  return {dx,dy};
}
