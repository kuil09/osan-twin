import type { BusStop } from "@/components/BusPanel";
import type { HomeMarker } from "@/components/CityMap";
import { clayIcon } from "./clay-icons";
import { haversineM } from "./format";
import { HOME_RADIUS_M } from "./home-range";

type Point = {lat:number; lon:number};
export type Stop = Omit<BusStop,"dist_m"> & {
  boarding?: "terminal" | "listed";
  terminal_routes?: string[];
  passing_routes?: string[];
  city?: string;
};
export type Platform = Stop & {dist_m:number};
export type Directory = { stops:Stop[]; other_stops?:Stop[] };
export type NearbyStops = {stop?:BusStop|null; stops?:BusStop[]};

export const stopKey=(s:Stop)=>"stop:"+s.station_id;
export const stopName=(s:Stop)=>[s.name,s.station_no].filter(Boolean).join(" ");
export function stopDirection(stop:Stop) {
  if (stop.boarding==="terminal") return ["종점",...(stop.terminal_routes ?? [])].join(" · ");
  if (stop.boarding==="listed") return stop.passing_routes?.length ? "경유 · "+stop.passing_routes.join(" · ") : "정류장 위치";
  if (stop.direction) return "다음 정류장 · "+stop.direction;
  return stop.directionExamples?.map(({route_no,next_stop})=>route_no+"번 → "+next_stop).join(" / ") || "";
}

// A platform is a boarding point, not a stop name or a street. Even two
// platforms with identical coordinates may be served by different routes.
export function stopDirectory(directory:Directory|null, fallback?:NearbyStops|null) {
  const rows = new Map<string,Stop>();
  for(const row of [...(directory?.stops ?? []), ...(directory?.other_stops ?? [])]) rows.set(row.station_id,row);
  for(const row of [...(fallback?.stops ?? []),fallback?.stop]) {
    if (row && !rows.has(row.station_id)) rows.set(row.station_id,row);
  }
  return [...rows.values()];
}
export function stopMarkers(rows:Stop[]):HomeMarker[] {
  return rows.map(stop=>({
    id:stopKey(stop),kind:"stop",label:stop.name,lat:stop.lat,lon:stop.lon,image:clayIcon("bus_stop"),
    lines:[stop.station_no ? "정류장 "+stop.station_no : "",stopDirection(stop)],
  }));
}

export function stopsFrom(rows:Stop[],origin?:Point|null) {
  return rows.map(s=>({...s, dist_m: origin ? Math.round(haversineM(origin.lat,origin.lon,s.lat,s.lon)) : Infinity}))
    .sort((a,b)=>a.dist_m-b.dist_m || a.station_id.localeCompare(b.station_id));
}

export function otherPlatform(rows:Platform[],first:Platform|undefined,pins:string[]) {
  if (!first) return;
  const options=rows.filter(s=>!s.boarding && s.station_id!==first.station_id);
  // Users may pin a stop for a commute away from home. Keep this choice
  // visible, then prefer a close namesake without assuming its direction.
  for (const key of pins) if (key.startsWith("stop:")) {
    const saved=options.find(s=>stopKey(s)===key);
    if(saved) return saved;
  }
  return options.filter(s=>s.name.replace(/\s/g,"")===first.name.replace(/\s/g,""))
    .map(s=>({s,d:haversineM(first.lat,first.lon,s.lat,s.lon)}))
    .filter(p=>p.d<=300).sort((a,b)=>a.d-b.d)[0]?.s ?? options.find(s=>s.dist_m<=HOME_RADIUS_M);
}

export function homePlatform(rows:Platform[],pins:string[],chosen?:string) {
  const available = rows.filter(s=>!s.boarding);
  const choice=available.find(s=>s.station_id===chosen && s.dist_m<=HOME_RADIUS_M);
  if (choice) return choice;
  for (const key of pins) {
    if (key.startsWith("stop:")) {
      const found=available.find(s=>stopKey(s)===key);
      if(found) return found;
    }
  }
  return available[0];
}

// A remote selection must offer its own neighbours. A saved home changes the
// displayed distance, never which street we use to look for another platform.
export function alternatives(rows:Platform[],selected:Platform,home:boolean) {
  const local=home && selected.dist_m<=HOME_RADIUS_M;
  const result=rows.flatMap(s=>{
    if (s.boarding || s.station_id===selected.station_id) return [];
    const dist=haversineM(selected.lat,selected.lon,s.lat,s.lon);
    if (dist>HOME_RADIUS_M && !(local && s.dist_m<=HOME_RADIUS_M)) return [];
    return [{stop:home ? s : {...s,dist_m:Math.round(dist)},dist}];
  });
  return result.sort((a,b)=>a.dist-b.dist).map(s=>s.stop);
}
