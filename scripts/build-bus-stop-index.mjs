// node --experimental-strip-types scripts/build-bus-stop-index.mjs
// Local snapshots only. Map of GBIS station ID to optional public ARS number
// and the same unambiguous next stops shown by the selected-stop timetable.
import { registerHooks } from "node:module";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const src = new URL("../src/",import.meta.url);
const main = resolve(process.argv[1])===fileURLToPath(import.meta.url);
if (main) registerHooks({
  resolve(id,ctx,next) {
    if (!ctx.parentURL?.startsWith(src.href)) return next(id,ctx);
    if (id.endsWith(".json")) return {...next(id,ctx),importAttributes:{type:"json"}};
    if (id.startsWith("@/")) return next(new URL(id.slice(2)+".ts",src).href,ctx);
    if (id.startsWith(".")) return next(id+".ts",ctx);
    return next(id,ctx);
  }
});

export async function buildStopIndex() {
  const { homeDistrict } = await import("../src/lib/home-candidate.ts");
  const { loadRelayStops, isBoardingStop } = await import("../src/lib/osan-stops.ts");
  const { stationTimetable, platformDirection } = await import("../src/lib/live/bus-schedule.ts");
  const { haversineM } = await import("../src/lib/format.ts");
  const { collected_at, stops } = await loadRelayStops();
  const { features } = JSON.parse(await readFile(new URL("../data/facilities.geojson",import.meta.url),"utf8"));
  const facilities = features.filter(f=>f.properties.ds==="datago_molit_bus_stops");
  const index = {};
  for (const stop of stops) {
    const id=stop.station_id;
    if(index[id]) throw Error("Duplicate platform "+id);
    const timetable = await stationTimetable(id,new Date(collected_at));
    if (!timetable || timetable.routes.some(r=>!r.id || !/^GGB\d+$/.test(r.id))) throw Error("Invalid route for "+id);
    const entry=platformDirection(timetable.routes);
    const matches=facilities.filter(f=>f.properties.sid==="GGB"+id);
    if(matches.length===1) {
      const {properties:p,geometry:{coordinates:[lon,lat]}}=matches[0];
      // 모바일단축번호 is a string, never the last digits of the routing ID.
      if(p.source_id==="15067528" && p.source_release==="2026-11-09" && p.n===stop.name &&
        typeof p.mno==="string" && /^\d{5}$/.test(p.mno) &&
        facilities.filter(f=>f.properties.mno===p.mno).length===1 &&
        haversineM(stop.lat,stop.lon,lat,lon)<=5)entry.station_no=p.mno;
    }
    index[id]=entry;
  }
  // Preserve official listings outside the relay's boarding allowlist for
  // orientation only. A missing route is not evidence of closure.
  const {routes}=JSON.parse(await readFile(new URL("../data/bus_routes.json",import.meta.url),"utf8"));
  const visits=new Map();
  for(const {id} of routes) {
    if(!/^GGB\d+$/.test(id))throw Error("Bad GBIS route "+id);
    const shape=JSON.parse(await readFile(new URL("../data/bus_shapes/"+id+".json",import.meta.url),"utf8"));
    shape.stops.forEach(({gbis_station_id:sid,name},i)=>{
      if(index[sid])return;
      if(!visits.has(sid))visits.set(sid,[]);
      visits.get(sid).push({name,number:shape.route_no,last:i===shape.stops.length-1});
    });
  }
  const other_stops=[];
  for(const {properties:p,geometry:{coordinates:[lon,lat]}} of facilities) {
    const station_id=p.sid.slice(3);
    if(index[station_id] || !isBoardingStop({name:p.n}))continue;
    if(!homeDistrict(lon,lat) || !/^GGB\d{9}$/.test(p.sid) || !/^\d{5}$/.test(p.mno) ||
       p.source_id!=="15067528" || p.source_release!=="2026-11-09")throw Error("Check listed station "+p.sid);
    const calls=visits.get(station_id)??[];
    if(calls.some(v=>v.name!==p.n))throw Error("Check route stop name "+p.sid);
    const terminal=calls.length && calls.every(v=>v.last);
    const numbers=[...new Set(calls.map(v=>v.number))].sort((a,b)=>a.localeCompare(b,"ko",{numeric:true}));
    const item={station_id,station_no:p.mno,name:p.n,lat,lon,routes:[],boarding:terminal?"terminal":"listed"};
    if(terminal)item.terminal_routes=numbers;
    else if(numbers.length)Object.assign(item,{city:p.city,passing_routes:numbers});
    other_stops.push(item);
  }
  return {
    collected_at,
    station_no_source:"https://www.data.go.kr/data/15067528/fileData.do",
    station_no_release:"2026-11-09",
    index, other_stops,
  };
}

if (main) {
  const data=await buildStopIndex();
  await writeFile(new URL("lib/live/boarding-index.json",src),JSON.stringify(data)+"\n");
}
