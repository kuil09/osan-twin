import type { HoursMap } from "./live/hours";
import type { Site } from "./map/sites";
import { siteSchedule } from "./map/site-status";
import { isCityLibrary, libraryBreak, libraryDay } from "./map/libraries";
import { seoulDay } from "./service-day";

type PlaceHours = { name?:string;kind:string;hours?:HoursMap;breaks?:HoursMap };

// One calculation for the day selector and the image. A blank schedule
// (especially on a public holiday) is not an announced closure.
export function visitDay(at:Date, site?:Site, place?:PlaceHours) {
  const kind=site?.model==="small_library" ? "library" : site?.model ?? place?.kind ?? "";
  const name=site?.name ?? place?.name ?? "";
  const library=kind==="library" && isCityLibrary(name) ? name : "";
  const clinic=kind==="clinic" || kind==="vet";
  const verb=clinic ? "진료" : kind==="library" ? "이용" : "영업";
  const d=seoulDay(at);
  const plan=site && siteSchedule(site,at);
  const hours=plan ? plan.hours : library ? libraryDay(library,at) : place?.hours?.[d.day];
  const off=plan ? plan.closed : hours===null;
  const closed=clinic ? "휴진" : kind==="library" ? "휴관" : "휴무";
  return { ...d,at,hours,off,kind,clinic,verb,library,reason:off ? plan?.reason || closed : "",
    pause:hours && (library ? libraryBreak(library) : site?.breakHours ?? place?.breaks?.[d.day]) };
}

export type VisitDay = ReturnType<typeof visitDay>;
