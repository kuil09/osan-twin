import { haversineM } from "../format";
import type { Camera } from "../live/cameras";
import type points from "./traffic-cameras.json";

export type LocalCamera = (typeof points.items)[number];

// The closest two local points (오산IC and 오산) are 546 m apart. A name
// alone never establishes identity. Keep the two match radii disjoint.
const samePointM = 100;
const nearbyM = 2000;

function label(name: string) {
  const text = name.replace(/\s+/g, "").toUpperCase();
  const prefix = /^\[([^\]]+)\]/.exec(text);
  return { road: prefix?.[1], name: text.slice(prefix?.[0].length ?? 0) };
}

// Only strip a route explicitly known for the selected location. Direction,
// interchange suffixes and tunnel numbers remain part of the name.
function sameRoad(local: LocalCamera, road?: string) {
  if (!road) return true;
  switch (local.slug) {
    case "osan":
    case "osan-rest-area":
      return road === "경부선" || road === "경부고속도로";
    case "seorang":
    case "seo-osan-jc":
    case "segyo-tunnel-2":
    case "jigot-bridge":
    case "north-osan-ic":
      return /^(?:수도권)?제2순환(?:선|고속도로)$|^봉담동탄(?:선|고속도로)$/.test(road);
    default:
      return false;
  }
}

function distance(local: LocalCamera, camera: Camera) {
  if (![local.lat, local.lon, camera.lat, camera.lon].every(Number.isFinite)) return Infinity;
  return haversineM(local.lat, local.lon, camera.lat, camera.lon);
}

export function matchCamera(local: LocalCamera, streams: readonly Camera[]): Camera | undefined {
  const target = label(local.name).name;
  const matches = streams.filter(camera => {
    const { name, road } = label(camera.name);
    return name === target && sameRoad(local, road) && distance(local, camera) <= samePointM;
  });
  return matches.length === 1 ? matches[0] : undefined;
}

// A separate location, never a second attempt at matching the requested
// camera. Exclude alternate directional labels for the same site too.
function siteName(name: string) {
  return label(name).name.replace(/\(.*$/, "").replace(/(?:상행|하행|상행선|하행선|남향|북향|동향|서향)$/, "");
}

export function nearbyCamera(local: LocalCamera, streams: readonly Camera[]): {camera: Camera; meters: number} | undefined {
  const target = siteName(local.name);
  const counts = new Map<string, number>();
  for (const camera of streams) {
    const name = label(camera.name).name;
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  let best: {camera: Camera; meters: number} | undefined;
  for (const camera of streams) {
    const name = label(camera.name).name;
    if (!name || counts.get(name) !== 1 || siteName(camera.name) === target) continue;
    const meters = distance(local, camera);
    if (!(meters > samePointM && meters <= nearbyM)) continue;
    if (!best || meters < best.meters || (meters === best.meters && camera.id < best.camera.id)) {
      best = {camera, meters};
    }
  }
  return best && { camera: best.camera, meters: Math.round(best.meters) };
}
