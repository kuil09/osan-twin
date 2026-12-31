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
