import type * as THREE from "three";
import type { RoadFeed } from "@/components/Traffic";

export const trafficSource = "https://gits.gg.go.kr/web/trafficInfo/webMapInfo.do?opt=6";
// 경기도 교통정보센터 지도 > 도로별 소통상태 기준속도
// https://gits.gg.go.kr/web/map/webMap.do?opt=6
// 2035 오산 도시기본계획 p.174 경기대로(국도 1호선)
// https://ebook.gg.go.kr/src/viewer/main.php?host=main&page=174&site=20200924_151732
export const trafficLevels = {
  slow: { tone: "slow", label: "정체", color: "#ed4542" },
  medium: { tone: "medium", label: "서행", color: "#ffb51c" },
  fast: { tone: "fast", label: "원활", color: "#00ba78" },
} as const;

// The feed has a bidirectional mean by name, not the link class or direction.
// Use the in-town thresholds for other names, not Overture's visual road class.
export function trafficStyle(road: string, speed: number) {
  const name = road.trim();
  if (!name || name === "-" || !Number.isFinite(speed) || speed <= 0) return null;
  const [low, high] = name.endsWith("고속도로") ? [40, 80] : name === "경기대로" ? [30, 40] : [15, 25];
  return speed < low ? trafficLevels.slow : speed < high ? trafficLevels.medium : trafficLevels.fast;
}

// Mirror live/its.ts including the shorter lifetime from 06:00 KST.
function expiresAt(feed: RoadFeed | null, now: number) {
  if (!feed?.fetchedAt || feed.stale || feed.unavailable || !feed.roads.length) return 0;
  return itsExpiresAt(feed.fetchedAt, now);
}

// Both ITS relay feeds use the same daytime/nighttime cadence.
export function itsExpiresAt(fetchedAt: string, now: number) {
  const stamp = Date.parse(fetchedAt);
  if (!Number.isFinite(stamp) || stamp > now) return 0;
  const hour = 3600_000;
  const kst = new Date(now + 9 * hour);
  if (kst.getUTCHours() >= 6) return stamp + hour;
  const morning = kst.setUTCHours(6, 0, 0, 0) - 9 * hour;
  return Math.min(stamp + 3 * hour, Math.max(morning, stamp + hour));
}

export function isTrafficFresh(feed: RoadFeed | null, now = Date.now()) {
  return expiresAt(feed, now) > now;
}

export type TrafficSpan = { road: string; start: number; end: number };

// Keep the traffic list and legend independent of the lazy-loaded Three.js bundle.
export function createTrafficLines(
  geometry: THREE.BufferGeometry, spans: TrafficSpan[],
  three: Pick<typeof THREE, "BufferAttribute" | "DynamicDrawUsage" | "Mesh" | "MeshBasicMaterial" | "DoubleSide" | "Color">,
) {
  geometry.deleteAttribute("normal");
  geometry.translate(0, .35, 0);
  const colors = geometry.getAttribute("color");
  const indices = colors.count > 65535 ? new Uint32Array(colors.count) : new Uint16Array(colors.count);
  const index = new three.BufferAttribute(indices, 1).setUsage(three.DynamicDrawUsage);
  geometry.setIndex(index);
  geometry.setDrawRange(0, 0);
  const mesh = new three.Mesh(geometry, new three.MeshBasicMaterial({
    vertexColors: true, side: three.DoubleSide, toneMapped: false,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1,
  }));
  mesh.visible = false;
  mesh.name = "traffic";
  // Only the underlying road is pickable.
  mesh.raycast = () => {};
  let timer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;
  function hide() {
    mesh.visible = false;
    geometry.setDrawRange(0, 0);
    clearTimeout(timer);
  }
  function update(feed: RoadFeed | null) {
    hide();
    const now = Date.now(), expiry = expiresAt(feed, now);
    if (disposed || !feed || expiry <= now) return;
    const paints = new Map<string, THREE.Color>();
    for (const { road, speed } of feed.roads) {
      const style = trafficStyle(road, speed);
      if (style) paints.set(road.trim(), new three.Color(style.color));
    }
    // Unmeasured roads don't enter the draw list, even after a partial refresh.
    let count = 0;
    for (const { road, start, end } of spans) {
      const paint = paints.get(road);
      if (!paint) continue;
      for (let i = start; i < end; i++) {
        indices[count++] = i;
        colors.setXYZ(i, paint.r, paint.g, paint.b);
      }
    }
    if (!count) return;
    colors.needsUpdate = index.needsUpdate = true;
    geometry.setDrawRange(0, count);
    mesh.visible = true;
    timer = setTimeout(hide, expiry - now);
  }
  function dispose() {
    if (disposed) return;
    disposed = true;
    hide();
    mesh.removeFromParent();
    geometry.dispose();
    mesh.material.dispose();
  }
  return { mesh, update, dispose };
}
