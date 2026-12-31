import type { BoardingStop } from "@/lib/boarding-stops";
import { calendarPath } from "@/lib/calendar-link";
import { agendaFor, includesPeriodDay } from "@/lib/event-calendar";
import { DAY_MS, seoulDay } from "@/lib/service-day";
import type { LifeRecord } from "@/lib/local-data";
import type { StationRoute, NextSchedule } from "@/lib/live/bus-schedule";
import type { Facility } from "@/lib/map/municipal";
import type { ParkSite } from "@/lib/map/parks";
import { isTrafficFresh, trafficStyle } from "@/lib/map/traffic-lines";
import type { RoadFeed } from "@/components/Traffic";

type Row = Record<string, unknown>;
type Input = Record<string, string>;
type Field = { type:"string"; description:string; enum?:string[]; maxLength?:number; pattern?:string };
type Runtime = { signal?: AbortSignal };
type Reply = { status:"ok"|"empty"|"unavailable"|"invalid"; note:string; url:string; total:number; items:Row[] };
type Client = <T>(url:string, seconds:number, signal?:AbortSignal)=>Promise<T>;

const directory = "/api/bus-stops";
const app = "https://osan-twin.vercel.app/";
const outputSchema = {
  type:"object", additionalProperties:false,
  required:["status","note","url","total","items"],
  properties:{
    status:{type:"string",enum:["ok","empty","unavailable","invalid"]},
    note:{type:"string"}, url:{type:"string"}, total:{type:"integer",minimum:0},
    items:{type:"array",items:{type:"object"},maxItems:20},
  },
};

// Separate from the user's UI. Only fixed public paths and already validated
// platform IDs may leave this module. Search terms never enter a request.
export function publicReader():Client {
  type Entry = { data:Promise<unknown>; until:number };
  const cache = new Map<string, Entry>();
  return async function read<T>(url:string, seconds:number, signal?:AbortSignal) {
    signal?.throwIfAborted();
    const now = Date.now();
    let entry = cache.get(url);
    if (!entry || entry.until <= now) {
      const data = fetch(url, { credentials:"omit", redirect:"error", referrerPolicy:"no-referrer",
        signal: AbortSignal.timeout(12_000) }).then(response => {
        if (!response.ok) throw new Error("Public feed unavailable");
        return response.json();
      });
      entry = {data, until:now + seconds * 1000};
      cache.delete(url);
      if (cache.size >= 24) cache.delete(cache.keys().next().value!);
      cache.set(url,entry);
      void data.catch(() => { if (cache.get(url) === entry) cache.delete(url); });
    }
    // One cancelled reader must not kill another reader's shared request.
    const value = await entry.data;
    signal?.throwIfAborted();
    return value as T;
  };
}

function reply(items:Row[], note:string, path="", status?:Reply["status"]):Reply {
  return {status:status ?? (items.length ? "ok" : "empty"),note,url:app+path,total:items.length,items:items.slice(0,20)};
}
const invalid = () => reply([], "입력 형식과 선택할 수 있는 값을 확인하세요.", "", "invalid");
const unavailable = () => reply([], "지금은 이 자료를 제공할 수 없습니다.", "", "unavailable");
const normalize = (s:string) => s.toLowerCase().replace(/\s/g,"");
const match = (s:string, query:string) => normalize(s).includes(normalize(query));
const day:Field = {type:"string",enum:["today","tomorrow"],description:"한국 시각 기준 오늘 또는 내일. 생략하면 오늘."};
const query:Field = {type:"string",description:"명칭의 일부. 개인 주소나 좌표는 입력하지 마세요.",maxLength:48};

function define(name:string, description:string, properties:Record<string,Field>, required:string[],
  read:(input:Input, signal?:AbortSignal)=>Promise<Reply>) {
  return {
    name, description, inputSchema:{type:"object",properties,required,additionalProperties:false},outputSchema,
    async execute(value:unknown,{signal}:Runtime={}) {
      signal?.throwIfAborted();
      if (!value || typeof value!=="object" || Array.isArray(value)) return invalid();
      const input:Input = {};
      for (const [key,raw] of Object.entries(value)) {
        if (!Object.hasOwn(properties,key) || typeof raw!=="string" || !raw.trim()) return invalid();
        const field = properties[key];
        if (raw.length > (field.maxLength ?? 48) || (field.enum && !field.enum.includes(raw)) ||
            (field.pattern && !new RegExp(field.pattern).test(raw))) return invalid();
        input[key]=raw.trim();
      }
      if (required.some(key=>!input[key])) return invalid();
      try {
        const result=await read(input,signal);
        signal?.throwIfAborted();
        return result;
      } catch {
        signal?.throwIfAborted();
        return unavailable();
      }
    },
  };
}

type StationList = {collected_at:string; stops:BoardingStop[]};
type Departure = {date:string; time:string; destination:string; service:string; serviceDate:string};
type Rail = {asOf:string; serviceDate:string; type:string; rows:Departure[]};
type Schedule = {station_id:string; routes:StationRoute[]; schedule_date:string; schedule_day:string;
  schedule_at:string; next_schedule?:NextSchedule};

export function publicTools(read=publicReader()) {
  return [
    define("osan_find_stops","오산에서 탈 수 있는 버스 정류장을 이름 또는 정류장 번호로 조회합니다. 같은 이름도 방향별로 구분합니다.",
      {query},["query"],async ({query},signal)=>{
        const data = await read<StationList>(directory,3600,signal);
        const rows = data.stops.filter(s=>match(s.name,query) || s.station_no===query).map(s=>({
          name:s.name, stationId:s.station_id, number:s.station_no,
          nextStop:s.direction, directions:s.directionExamples, routes:s.routes.map(r=>r.route_no),
        }));
        return reply(rows,`${data.collected_at} 기준. 방향과 번호를 확인한 뒤 stationId로 운행표를 조회하세요.`);
      }),
    define("osan_bus_schedule","승강장별 버스 진행 방향과 기점 출발 기준 첫차·막차, 배차 간격을 조회합니다. 실시간 예측은 제공하지 않습니다.",
      {stationId:{type:"string",description:"osan_find_stops가 반환한 stationId",pattern:"^[0-9]{6,12}$"},day,
        route:{type:"string",description:"원하는 버스 번호. 예를 들어 53-1",maxLength:20}},["stationId"],async ({stationId,route,day},signal)=>{
        const list=await read<StationList>(directory,3600,signal);
        const stop=list.stops.find(s=>s.station_id===stationId);
        if (!stop) return invalid();
        const today=seoulDay(new Date()).date;
        const data=await read<Schedule>(`/api/arrivals?stationId=${stationId}&only=timetable&day=${today}`,3600,signal);
        const next=day==="tomorrow" ? data.next_schedule : undefined;
        if (data.station_id!==stationId || data.schedule_date!==today ||
            (day==="tomorrow" && next?.date!==seoulDay(new Date(Date.now()+DAY_MS)).date)) return unavailable();
        const rows=data.routes.filter(r=>!route || r.route_no===route).map(r=>{
          const line={...r,...next?.changes.find(n=>n.id===r.id)};
          return {station:stop.name, number:stop.station_no, route:line.route_no, nextStop:line.next_stop,
            origin:line.origin, destination:line.destination, firstFromOrigin:line.first, lastFromOrigin:line.last,
            minIntervalMinutes:line.interval_min,maxIntervalMinutes:line.interval_max,
            ...(route && line.journey ? {remainingStops:line.journey.after} : {})};
        });
        return reply(rows,`${next?.date ?? today} ${next?.day ?? data.schedule_day} · 기점 또는 회차지 출발 시각 · ${next?.collected ?? data.schedule_at} 기준`);
      }),
    define("osan_station_departures","오산역의 전철 또는 일반열차 출발 예정 시각을 한국 시간 순으로 조회합니다. 좌석 및 실시간 운행은 별도로 확인하세요.",
      {line:{type:"string",enum:["metro","train"],description:"전철 metro, 일반열차 train"},
       direction:{type:"string",enum:["up","down"],description:"상행은 수원·서울 방면, 하행은 평택·천안 방면. 실제 종착역을 확인하세요."},day},
      ["line","direction"],async ({line,direction,day="today"},signal)=>{
        const data=await read<Rail>(`/api/station-times?line=${line}&direction=${direction}&day=${day}`,30,signal);
        const now=Date.now();
        const date=seoulDay(new Date(now+(day==="tomorrow"?DAY_MS:0))).date;
        if (data.serviceDate!==date) return unavailable();
        const rows=data.rows.filter(r=>Date.parse(r.date+"T"+r.time+":00+09:00")+60_000>now);
        return reply(rows,`${date} ${data.type} 운행표 · ${data.asOf} 기준 · 출발일과 종착역을 확인하세요.`,
          "#site-osan-station"+(day==="tomorrow"?"/tomorrow":""));
      }),
    define("osan_public_places","오산시 공공시설·공원을 명칭으로 조회해 연락처와 공식 안내를 찾습니다.",
      {query},["query"],async ({query},signal)=>{
        const {facilities,parks}=await read<{facilities:Facility[];parks:ParkSite[]}>("/api/municipal",3600,signal);
        const rows:Row[]=facilities.filter(f=>match(f.name,query)).map(f=>({name:f.name,address:f.address,
          phone:f.phone,phoneLabel:f.phoneLabel,homepage:f.homepage,hours:f.hours,notices:f.noticeUrl,asOf:f.checkedAt}));
        for (const p of parks) if (match(p.name,query)) rows.push({name:p.name,address:p.address,manager:p.manager,
          homepage:p.managerUrl,notices:p.noticeUrl,url:app+"#site-"+p.id});
        return reply(rows,"시립 시설과 주요 공원에서 명칭이 일치하는 곳입니다. 시설별 공지에서 임시 휴관 여부를 확인하세요.");
      }),
    define("osan_calendar","오늘 이후 날짜의 오산 행사, 신청 마감 또는 장기 일정을 조회합니다. 장기 일정은 해당 날짜의 운영을 보장하지 않습니다.",
      {date:{type:"string",description:"한국 달력 날짜 YYYY-MM-DD. 생략하면 오늘.",pattern:"^20[0-9]{2}-[0-9]{2}-[0-9]{2}$"},
       view:{type:"string",enum:["day","periods"],description:"날짜에 지정된 일정 day 또는 기간 중인 장기 행사 periods"}},[],
      async ({date,view},signal)=>{
        const now=new Date(), today=seoulDay(now).date;
        const d=date ?? today;
        if (d<today || !Number.isFinite(Date.parse(d)) || new Date(d).toISOString().slice(0,10)!==d) return invalid();
        const {local_events}=await read<{local_events:LifeRecord[]}>("/api/calendar",60,signal);
        const agenda=agendaFor(local_events,d,now);
        const long=view==="periods";
        const state={date:d,view:long ? "periods" as const : "month" as const,periodDay:long};
        const entries=long ? agenda.periods.filter(item=>includesPeriodDay(item,d)).map(item=>({item,labels:["기간 중"]}))
          : agenda.byDay.get(d) ?? [];
        return reply(entries.map(({item,labels})=>({title:item.title,labels,place:item.place,
          start:item.start,end:item.end,source:item.source,url:app+calendarPath(state,today,item.id)})),
          d+(long?" · 휴관일과 실제 회차는 상세 일정에서 확인하세요.":" · 접수와 행사 날짜를 구분하세요."),calendarPath(state,today));
      }),
    define("osan_traffic","오산의 최근 10분 미만 도로명별 양방향 평균 소통 상태를 조회합니다. 관측이 없으면 상태를 추정하지 않습니다.",
      {road:{...query,description:"도로 이름의 일부. 생략하면 평균 속도가 낮은 도로부터 20곳."}},[],async ({road},signal)=>{
        const traffic=await read<RoadFeed>("/api/traffic",30,signal);
        if (!isTrafficFresh(traffic)) return reply([],"최근 10분 이내 관측 자료가 없습니다.","#cctv","unavailable");
        const rows=traffic.roads.flatMap(({road:name,speed})=>{
          const status=trafficStyle(name,speed);
          return status && (!road || match(name,road)) ? [{road:name,condition:status.label}] : [];
        });
        return reply(rows,`국가교통정보센터 · 가장 이른 관측 ${traffic.fetchedAt} · 도로명별 양방향 평균`);
      }),
  ];
}
