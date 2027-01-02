import type { Stop } from "./stop-directory";

export function publicNumber(stop:Pick<Stop,"station_no">) {
  return typeof stop.station_no==="string" && /^\d{5}$/.test(stop.station_no) ? stop.station_no : undefined;
}

// Keep complete public route numbers, including school, airport and branch suffixes.
function routeList(numbers:string[]) {
  for (let n=Math.min(numbers.length,5); n>0; n--) {
    const value=numbers.slice(0,n).join(" · ")+(n<numbers.length ? " 외 "+(numbers.length-n)+"개" : "");
    if (n===1 || value.length<=24) return value;
  }
  return "";
}

// Only the selected platform's static listing. The live feed, user's location
// and selected timetable date are intentionally outside this interface.
export function busShare(stop:Pick<Stop,"station_no"|"boarding"|"terminal_routes"|"passing_routes"|
  "routes"|"direction"|"directionExamples">) {
  const terminal=stop.boarding==="terminal";
  const category=[terminal ? "버스 종점" : "버스 정류장",publicNumber(stop)].filter(Boolean).join(" · ");
  const facts:{label:string;value:string}[]=[];
  const source=terminal ? stop.terminal_routes : stop.boarding==="listed" ? stop.passing_routes :
    stop.routes.map(r=>r.route_no);
  const routes=new Set(source?.map(n=>n.trim()).filter(Boolean));

  if (!stop.boarding) {
    if (stop.direction?.trim()) facts.push({label:"다음 정류장",value:stop.direction.trim()});
    else for (const example of stop.directionExamples ?? []) {
      const no=example.route_no.trim(), next=example.next_stop.trim();
      // Never imply that one branch's next stop applies to the whole platform.
      if (!next || !routes.delete(no)) continue;
      facts.push(no.length<=4 ? {label:no+"번",value:"다음 정류장 · "+next}
        : {label:"다음 정류장",value:no+" → "+next});
      if (facts.length===2) break;
    }
  }
  if (routes.size) {
    const label=terminal ? "종착 노선" : facts.length && !stop.direction?.trim() ? "다른 노선" : "경유 노선";
    facts.push({label,value:routeList([...routes])});
  }
  if (terminal) facts.push({label:"타는 곳",value:"가까운 승차 정류장을 이용하세요."});
  if (stop.boarding==="listed") facts.push({label:"승차 안내",value:"경기버스에서 승차 여부를 확인하세요."});
  return {category,facts};
}
