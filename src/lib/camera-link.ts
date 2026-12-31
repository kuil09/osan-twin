import cameras from "./map/traffic-cameras.json";

type Camera = (typeof cameras.items)[number];

// Public names are stable across provider ID changes. No operator stream,
// coordinates, user-entered query or playback state belongs in the URL.
export function cameraHash(camera?:Camera) {
  return camera ? "#cctv/"+camera.slug : "#cctv";
}

export function cameraRoute(hash:string) {
  if (hash!=="#cctv" && !hash.startsWith("#cctv/")) return;
  // A retired or malformed link should still let people pick a point.
  return {camera:cameras.items.find(item=>cameraHash(item)===hash)};
}
