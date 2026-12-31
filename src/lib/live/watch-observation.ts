import { itsExpiresAt } from "@/lib/map/traffic-lines";

// Both feeds are public. Keep the last observation separate from its expiry:
// the map may otherwise present an idle WebGL frame for several minutes.
export function watchObservation(
  stamp: string | null | undefined, stale: boolean | undefined, onExpiry: () => void,
) {
  if (!stamp || stale) return;
  let timer = 0;
  function stop() {
    window.clearTimeout(timer);
    document.removeEventListener("visibilitychange", check);
  }
  function check() {
    window.clearTimeout(timer);
    const now = Date.now();
    const delay = itsExpiresAt(stamp!, now) - now;
    if (delay <= 0) {
      stop();
      onExpiry();
    } else {
      timer = window.setTimeout(check, delay);
    }
  }
  document.addEventListener("visibilitychange", check);
  check();
  return stop;
}
