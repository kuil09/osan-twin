import { activity, libraryHours, openState, type HoursMap } from "./hours";
import { isCityLibrary } from "../map/libraries";

export const DIRECTORY_PERIOD = 15 * 60_000;

// A profile contains weekly hours, not live attendance. Reuse the same KST
// calculation as the API, including yesterday's overnight shift. A library
// can have a dated exception, so rebuild its day at the midnight boundary.
type TimedPlace = {name:string; kind:string; hours?:HoursMap; breaks?:HoursMap};
export function atLocalMinute<T extends TimedPlace>(row:T, at:Date):T {
  if (!row.hours) return row;
  const hours = row.kind === "library" && isCityLibrary(row.name)
    ? libraryHours(undefined, at, row.name) : row.hours;
  const state = openState(hours, at, row.breaks);
  return {
    ...row, hours, open: state.open, closing_soon: state.closingSoon,
    closes_at: state.closesAt, activity: activity(state,row.kind),
  };
}

export function nearbyHighlights<T extends {open:boolean|null;kind:string}>(places:T[]) {
  const open = places.filter(place => place.open);
  const shown = open.slice(0,12);
  for (const kind of ["pharmacy","shop"]) {
    const first = open.find(place => place.kind === kind);
    if (first && !shown.includes(first)) shown.push(first);
  }
  return shown;
}

// Align to the civil minute; one immediate correction on resume, no ticks
// in the background and no network call when only a clock value changes.
export function onScheduleMinute(update:(now:Date)=>void) {
  let timer = 0;
  let minute = Math.floor(Date.now()/60_000);
  const tick = () => {
    window.clearTimeout(timer);
    if (document.hidden) return;
    const date = new Date();
    const next = Math.floor(date.getTime()/60_000);
    if (minute !== next) {
      minute = next;
      update(date);
    }
    timer = window.setTimeout(tick, 60_000 - date.getTime()%60_000);
  };
  document.addEventListener("visibilitychange",tick);
  tick();
  return () => {
    document.removeEventListener("visibilitychange",tick);
    window.clearTimeout(timer);
  };
}
