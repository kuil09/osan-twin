import { haversineM } from "../format";
import type { Camera } from "../live/cameras";
import type points from "./traffic-cameras.json";

export type LocalCamera = (typeof points.items)[number];

// The two western Segyo feeds are only 33 m apart. ITS rounds the
// longitude to 3 decimals (up to 45 m); never pick the nearest camera.
// Keep the location, road, direction and index as one indivisible identity.
function canonical(name: string) {
  return name.replace(/\s+/g, "").toUpperCase()
    .replace(/^\[경부고속도로\]/, "[경부선]")
    .replace(/^\[국도1호선\]/, "[국도1]");
}

export function matchCamera(local: LocalCamera, streams: readonly Camera[]): Camera | undefined {
  const title = canonical(local.itsName ?? local.name);
  const matches = streams.filter(camera => canonical(camera.name) === title &&
    [local.lat,local.lon,camera.lat,camera.lon].every(Number.isFinite) &&
    haversineM(local.lat, local.lon, camera.lat, camera.lon) <= 60);
  return matches.length === 1 ? matches[0] : undefined;
}

function localFeed(point: LocalCamera) {
  return point.viewerId === 17358 || point.viewerId === 17359;
}

// Stable, public detail pages only. The browser scrolls to the page's own
// video anchor. No searches, raw media addresses or viewer location are sent.
export function cameraViewer(point: LocalCamera) {
  const id = point.viewerId;
  const anchor = localFeed(point) ? `cctv-gits-${id}` : "cctv-hls-video";
  return `https://mylink.kr/cctv/${id}#${anchor}`;
}
