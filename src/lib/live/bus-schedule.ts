import { readFile } from "node:fs/promises";
import path from "node:path";
import { isBoardingStop, loadRelayStops, type RelayStop } from "@/lib/osan-stops";
import { DAY_MS, seoulDay } from "@/lib/service-day";
import { cached } from "@/lib/live/cache";

import holidayFile from "./bus-holidays.json";

// GBIS 노선현황 lists public holidays separately from Sundays. Match by
// busInfoView route ID, route number and endpoints; never infer a holiday
// schedule from a village bus's generic "weekend" entry.
const official: Record<string, {
  centerId: string;
  up_first?: string; up_last?: string; down_first?: string; down_last?: string;
  peak?: number; off_peak?: number;
}> = holidayFile.routes;

type Line = RelayStop["routes"][number];
type Shape = {
  start: string;
  end: string;
  stops: Array<{ gbis_station_id: string; name: string }>;
  first_last: Record<string, string | null>;
  headway_min: Record<string, number | null>;
};

export type StationRoute = Line & {
  timetable_url: string | null;
  next_stop: string | null;
  journey?: { before: string[]; after: string[] };
  origin: string | null;
  destination: string | null;
  first: string | null;
  last: string | null;
  interval_min: number | null;
  interval_max: number | null;
};

// A platform may feed several branches. Only advertise a common next
// stop if every route at this platform confirms it. Keep route names on
// individual examples so riders can distinguish opposite platforms.
export function platformDirection(routes: StationRoute[]) {
  const first = routes[0]?.next_stop;
  if (first && routes.every(route => route.next_stop === first)) return { direction: first };
  const examples: { route_no: string; next_stop: string }[] = [];
  for (const { route_no, next_stop } of routes) {
    if (!next_stop || examples.some(row => row.next_stop === next_stop)) continue;
    examples.push({ route_no, next_stop });
    if (examples.length === 2) break;
  }
  return { directionExamples: examples };
}

async function shape(id: string) {
  if (!/^GGB\d{6,12}$/.test(id)) return null;
  return cached(`schedule:${id}`, Infinity, async () => {
    const file = path.join(process.cwd(), "data", "bus_shapes", id + ".json");
    const { stops, start, end, first_last, headway_min } = JSON.parse(await readFile(file, "utf8")) as Shape;
    return { stops, start, end, first_last, headway_min };
  }).catch(() => null);
}

async function atStop(line: Line, station: string, prefix: string, includeJourney: boolean): Promise<StationRoute> {
  const listing = official[line.id];
  const page = line.is_village ? "townBus.action?cmd=townBus" : "metroBus.action?cmd=metroBusList";
  const info: StationRoute = {
    ...line,
    timetable_url: listing ? `https://www.gbis.go.kr/service/busInfo/${page}&centerId=${listing.centerId}` : null,
    next_stop: null, origin: null, destination: null, first: null, last: null,
    interval_min: null, interval_max: null,
  };
  const data = await shape(line.id);
  if (!data) return info;
  const { stops, start, end, first_last, headway_min } = data;
  if (end.includes("인천공항")) info.timetable_url = "https://www.gbis.go.kr/service/busInfo/airpIncheonBus.action?cmd=airpIncheon";
  if (end.includes("김포공항")) info.timetable_url = "https://www.gbis.go.kr/service/busInfo/airpGimpoBus.action?cmd=airpGimpo";
  const holiday = prefix === "holiday";
  const intervals = (holiday ? [listing?.peak, listing?.off_peak] : [headway_min[prefix + "peak"], headway_min[prefix + "off_peak"]])
    .filter((n): n is number => n != null && n > 0);
  if (intervals.length === 2) {
    info.interval_min = Math.min(...intervals);
    info.interval_max = Math.max(...intervals);
  }

  // Use the exact directed stop ID. A platform may be visited multiple times,
  // and the turn can be a pair of consecutive stops sharing the same name.
  const index = stops.findIndex(s => s.gbis_station_id === station);
  // A terminal arrival has no onward leg. A route starting and ending at
  // the same platform (e.g. 한신대학교 56) still has one boarding direction.
  if (index < 0 || !stops[index + 1] ||
      stops.some((s,i) => i>index && i<stops.length-1 && s.gbis_station_id===station)) return info;
  // A non-boarding turnaround must never lead us to suggest a stop
  // on the return leg. Unknown or repeated turns cannot safely be skipped.
  if (isBoardingStop(stops[index + 1])) info.next_stop = stops[index + 1].name;
  const turn = stops.findIndex(s => s.name === end);
  if (turn < 1 || start === end || stops.some((s, i) => i > turn + 1 && s.name === end)) return info;
  if (index === turn && stops[index + 1].name === end) return info;
  const outbound = index < turn;
  if (!info.next_stop) {
    const limit = outbound ? turn : stops.length - 1;
    for (let i = index + 2; i <= limit; i++) {
      if (isBoardingStop(stops[i])) {
        info.next_stop = stops[i].name;
        break;
      }
    }
    if (!info.next_stop) return info;
  }
  info.origin = outbound ? start : end;
  info.destination = outbound ? end : stops[stops.length - 1].name;
  if (includeJourney) {
    // Never mix the other side of the road into this direction. GBIS can
    // publish different arrival and boarding platforms at the same turn.
    const first = outbound ? 0 : turn + Number(stops[turn+1]?.name === end);
    const last = outbound ? turn : stops.length - 1;
    const boarding = (from: number, until: number) =>
      stops.slice(from, until).filter(isBoardingStop).map(s => s.name);
    info.journey = { before: boarding(first, index), after: boarding(index + 1, last + 1) };
  }
  // These are departure times at the route origin/turn, never stop ETAs.
  if (holiday) {
    info.first = (outbound ? listing?.up_first : listing?.down_first) ?? null;
    info.last = (outbound ? listing?.up_last : listing?.down_last) ?? null;
    return info;
  }
  const direction = prefix + (outbound ? "up_" : "down_");
  info.first = first_last[direction + "first"] ?? null;
  info.last = first_last[direction + "last"] ?? null;
  return info;
}

function scheduleClass(at:Date) {
  const {date, weekday, holiday} = seoulDay(at);
  const prefix = holiday ? "holiday" : weekday === 7 ? "sun_" : weekday === 6 ? "sat_" : "";
  const day = holiday ? "공휴일" : prefix === "sun_" ? "일요일" : prefix === "sat_" ? "토요일" : "평일";
  return {date, prefix, day};
}

export type NextSchedule = {
  date:string;
  day:string;
  collected:string;
  changes:Pick<StationRoute,"id"|"first"|"last"|"interval_min"|"interval_max">[];
};

export async function stationTimetable(stationId: string, at = new Date(), includeTomorrow = false, includeJourney = includeTomorrow) {
  const file = await loadRelayStops();
  const stop = file.stops.find(item => item.station_id === stationId);
  if (!stop) return null;
  const {date, prefix, day} = scheduleClass(at);
  const collected = (key:string) => key === "holiday" ? holidayFile.checked_at : file.collected_at;
  const rows = (key:string, journey = false) => Promise.all(stop.routes.map(line => atStop(line, stationId, key, journey)));
  const routes = await rows(prefix, includeJourney);
  // The nearby map only needs directions. Send date overrides with the
  // selected stop's arrival response, never another live request for tomorrow.
  let next_schedule:NextSchedule | undefined;
  if (includeTomorrow) {
    const next = scheduleClass(new Date(at.getTime()+DAY_MS));
    const changes:NextSchedule["changes"] = [];
    if (next.prefix !== prefix) {
      const upcoming = await rows(next.prefix);
      upcoming.forEach(({id,first,last,interval_min,interval_max},i)=>{
        const old = routes[i];
        if (first!==old.first || last!==old.last || interval_min!==old.interval_min || interval_max!==old.interval_max)
          changes.push({id,first,last,interval_min,interval_max});
      });
    }
    next_schedule = {date:next.date, day:next.day, collected:collected(next.prefix), changes};
  }
  return {
    routes, schedule_date:date, schedule_at:collected(prefix), schedule_day:day, next_schedule,
    timetable_url: "https://gbis.go.kr/gbis2014/schBus.action",
  };
}
