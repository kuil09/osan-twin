import { loadRelayStops, type RelayStop } from "@/lib/osan-stops";
import { cached } from "@/lib/live/cache";
import snapshot from "./live/boarding-index.json";

type Platform = {
  station_no?: string;
  direction?: string;
  directionExamples?: { route_no: string; next_stop: string }[];
};
export type BoardingStop = RelayStop & Platform;

// Generated offline with scripts/build-bus-stop-index.mjs. Do not combine
// directions from an older timetable with a replacement boarding manifest.
const index: Record<string, Platform | undefined> = snapshot.index;
export function loadBoardingStops() {
  return cached("boarding-stops", Infinity, async () => {
    const { collected_at, stops } = await loadRelayStops();
    const same = collected_at === snapshot.collected_at;
    return {
      collected_at,
      stops: stops.map((stop): BoardingStop => same ? { ...stop, ...index[stop.station_id] } : stop),
    };
  });
}
