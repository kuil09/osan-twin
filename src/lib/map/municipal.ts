import offices from "./municipal-offices.json";
import culture from "./municipal-culture.json";
import welfare from "./municipal-welfare.json";
import libraries from "./municipal-libraries.json";
import { parks, peacePark } from "./parks";

// through is an official end date. recentThrough only limits the app's
// recent list and badge, e.g. an undated local notice for 14 days after posting.
export type FacilityNotice = {title:string;date:string;url:string;through?:string;recentThrough?:string};
export type Facility = {
  name:string; homepage:string; manager:string; phone:string; phoneLabel?:string; noticeUrl?:string;
  padStation?:{ placement:string; phone:string };
  hours?:string; actions?:{label:string;url:string}[]; notices?:FacilityNotice[];
  parent?:string; address?:string; placement?:string; lat?:number; lon?:number; coordSource?:string;
  sources?:string[]; checkedAt:string; referenceDate?:string; coordDate?:string;
};

export const facilities: Facility[] = [...offices, ...libraries, ...culture, ...welfare];
const parents:Record<string,string> = {
  "세교복지타운 수영장":"세교복지타운",
  "고현초꿈키움도서관":"오산고현초등학교",
};

export function municipalEntries(name:string) {
  const park = [...parks,peacePark].find(p=>p.name === name);
  const matches = facilities.filter(f=>f.name===name || (f.name==="죽미체육공원" &&
    /^죽미체육공원 (?:[12]|다목적체육관)$/.test(name)));
  // A related site may have a separate building. Only put tenants that
  // actually share a facility under the same door.
  const tenants = facilities.filter(f=>(parents[f.name] ?? f.parent)===name &&
    !/별도|독립|증축동/.test(f.placement ?? ""));
  return { main:matches[0] as Facility|undefined, tenants, park };
}

// Both dates are Seoul calendar days. Count today as the first of 30 days.
export function recentNotice(item:{date:string;through?:string;recentThrough?:string}, today:string) {
  if (item.date>today) return false;
  const until=item.through ?? item.recentThrough;
  return until ? until>=today : Date.parse(item.date)>=Date.parse(today)-29*86400000;
}

export function recentBulletins(f:Facility, today:string) {
  return (f.notices ?? []).filter(item => recentNotice(item,today))
    .sort((a,b)=>b.date.localeCompare(a.date));
}
