import { currentJobs, validWhen, type CityJobs } from "@/lib/jobs";
import { filterStores, indexStores, initialFilter } from "@/lib/osaek-search";
import type { PayFeed } from "@/lib/live/osaek-directory";
import cameras from "@/lib/map/traffic-cameras.json";
import { cameraHash } from "@/lib/camera-link";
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
  type Entry = { data:Promise<unknown>; until:number; retryAt:number };
  const cache = new Map<string, Entry>();
  return async function read<T>(url:string, seconds:number, signal?:AbortSignal) {
    signal?.throwIfAborted();
    const now=Date.now();
    let entry=cache.get(url);
    if (!entry || entry.until<=now) {
      cache.delete(url);
      for (const [key,row] of cache) if (row.until<=now) cache.delete(key);
      // Bound in-flight and failed entries too. Changing the timetable key
      // cannot evict a pending download and start a second copy.
      if (cache.size>=24) {
        const old=Array.from(cache).find(([,row])=>Number.isFinite(row.until) && row.retryAt<=now);
        if(!old) throw new Error("Busy");
        cache.delete(old[0]);
      }
      const deadline=AbortSignal.timeout(12_000);
      let retryAt=0;
      const load=async()=>{
        const response=await fetch(url,{credentials:"omit",redirect:"error",referrerPolicy:"no-referrer",signal:deadline});
        if (!response.ok) {
          const retry=response.headers?.get("Retry-After")?.trim();
          if (retry && (response.status===429 || response.status===503)) {
            const until=/^\d+$/.test(retry) ? Date.now()+Number(retry)*1000 : Date.parse(retry);
            if (Number.isFinite(until)) retryAt=until;
          }
          throw new Error("Public feed unavailable");
        }
        return response.json();
      };
      const data=load().then(async value=>{
        // Retry only the local station timetable that expired in flight.
        // All readers share the same retry and original timeout.
        if (url.startsWith("/api/station-times?") && Number.isSafeInteger(value?.validUntil) &&
            now<value.validUntil && value.validUntil<=Date.now()) value=await load();
        if (Number.isSafeInteger(value?.validUntil) && value.validUntil<=Date.now()) throw new Error("Expired feed");
        return value;
      });
      const next={data,until:Infinity,retryAt:0};
      cache.set(url,next);
      entry=next;
      void data.then(value=>{
        const expires=Number.isSafeInteger(value?.validUntil) ? value.validUntil : Infinity;
        next.until=Math.min(expires,Date.now()+seconds*1000);
      },()=>{
        next.retryAt=retryAt;
        next.until=Math.max(retryAt,Date.now()+30_000);
      });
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

const serviceKinds=["kiosk","shelter","charger","ice","grit","yellow","care","inspection"];

// Load only the relevant static collection. Return an allowlist of public facts,
// never the map geometry, local selections or a query-bearing link.
async function localServices({kind,query}:Input) {
  function list<T extends {name:string;address:string;asOf:string}>(data:T[], note:string, fields:(item:T)=>Row, related?:(item:T)=>string[]) {
    // Joining “오산시 청학로” without its boundary would also match “오산시청”.
    const street=query?.replace(/^(?:경기도\s+)?오산시(?:\s+|$)/,"");
    const rows=data.filter(r=>!street || match(r.name,query) || match(r.address.replace(/^경기도 오산시 /,""),street) ||
      related?.(r).some(value=>match(value,street)))
      .map(r=>({name:r.name,address:r.address,asOf:r.asOf,...fields(r)}));
    return reply(rows,note,"#services/"+kind);
  }
  if(kind==="kiosk" || kind==="shelter") {
    const {default:data}=await import("@/lib/local-services/civic.json");
    if(kind==="kiosk") return list(data.kiosks,"등기사항증명서 발급 여부와 설치 장소별 운영시간입니다. 빈 시간대는 시설에 문의하세요.",
      r=>({detail:r.detail,registry:r.documents.registry,hours:r.hours,hoursNote:r.hoursNote,accessibility:r.accessibility}));
    return list(data.shelters,"민방위 지정 대피시설입니다. 현재 개방 여부와 대피 경로는 재난 안내와 현장 지시를 따르세요.",
      r=>({detail:r.detail,lookupUrl:r.lookupUrl}));
  }
  if(kind==="charger" || kind==="care" || kind==="inspection") {
    const {default:data}=await import("@/lib/local-services/daily.json");
    if(kind==="charger") return list(data.chargers,"전동휠체어 충전기 설치 정보입니다. 빈 시간대는 관리기관에 문의하세요. 이동지원 상담과 예약은 안내 화면을 확인하세요.",
      r=>({detail:r.detail,hours:r.hours,manager:r.manager,phone:r.phone,capacity:r.capacity,air:r.air,mobile:r.mobile}));
    if(kind==="care") return list(data.care,"지역아동센터 정원입니다. 현재 신청 가능 여부는 센터에 문의하세요.",
      r=>({capacity:r.capacity,phone:r.phone}));
    return list(data.inspections,"민간 검사소의 등록 항목입니다. 종합검사 가능 여부와 당일 접수 시간은 검사소에 문의하세요.",
      r=>({services:r.services,hoursText:r.hoursText,phone:r.phone,guideUrl:r.guideUrl}));
  }
  const {default:data}=await import("@/lib/local-services/street.json");
  if(kind==="ice") return list(data.ice,"상습 결빙 이력이 있는 구간입니다. 현재 결빙 여부는 이 자료로 알 수 없습니다.",
    r=>({lengthM:r.lengthM,detail:r.detail}));
  if(kind==="grit") return list(data.grit,"제설함 설치 위치와 개수입니다. 제설제 잔량은 현장에서 확인하세요.",
    r=>({count:r.count}));
  return list(data.yellow,"학교는 직선거리 400m 이내의 참고 지점입니다. 횡단 방향과 신호는 현장에서 확인하세요.",
    r=>({detail:r.detail,nearbySchools:r.nearbySchools,roads:r.roads,...(r.crossingCoincident ? {crossingCoincident:true} : {})}),
    r=>[...r.roads,...r.nearbySchools.map(s=>s.name)]);
}

export function publicTools(read=publicReader()) {
  return [
    define("osan_find_stops","오산에서 탈 수 있는 버스 정류장을 이름 또는 정류장 번호로 조회합니다. 같은 이름도 방향별로 구분합니다.",
      {query},["query"],async ({query},signal)=>{
        const data = await read<StationList>(directory,3600,signal);
        const rows = data.stops.filter(s=>match(s.name,query) || s.station_no===query).map(s=>({
          name:s.name, stationId:s.station_id, number:s.station_no,
          nextStop:s.direction, directions:s.directionExamples?.map(({route_no,next_stop})=>({route_no,next_stop})), routes:s.routes.map(r=>r.route_no),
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
        return reply(rows.map(({date,time,destination,service,serviceDate})=>({date,time,destination,service,serviceDate})),`${date} ${data.type} 운행표 · ${data.asOf} 기준 · 출발일과 종착역을 확인하세요.`,
          "#site-osan-station"+(day==="tomorrow"?"/tomorrow":""));
      }),
    define("osan_public_places","오산시 공공시설·공원을 명칭으로 조회해 연락처와 공식 안내를 찾습니다.",
      {query},["query"],async ({query},signal)=>{
        const {facilities,parks}=await read<{facilities:Facility[];parks:ParkSite[]}>("/api/municipal",3600,signal);
        const rows:Row[]=facilities.filter(f=>match(f.name,query)).map(f=>({name:f.name,address:f.address,
          phone:f.phone,phoneLabel:f.phoneLabel,homepage:f.homepage,hours:f.hours,notices:f.noticeUrl,asOf:f.referenceDate ?? f.checkedAt,checkedAt:f.checkedAt}));
        for (const p of parks) if ([p.name,...(p.aliases ?? [])].some(name=>match(name,query))) rows.push({
          name:p.name,address:p.address,manager:p.manager,phone:p.phone,asOf:p.referenceDate ?? p.checkedAt,checkedAt:p.checkedAt,
          homepage:p.managerUrl,notices:p.noticeUrl,url:app+"#site-"+p.id});
        return reply(rows,"시립 시설과 주요 공원에서 명칭이 일치하는 곳입니다. 시설별 공지에서 임시 휴관 여부를 확인하세요.");
      }),
    define("osan_local_services","오산시 생활시설과 도로 안전 정보를 분류별로 조회합니다. 시설 이름, 주소, 자료 기준일을 제공합니다.",
      {kind:{type:"string",enum:serviceKinds,description:"민원발급기 kiosk, 민방위 대피시설 shelter, 전동휠체어 충전기 charger, 상습 결빙구간 ice, 제설함 grit, 옐로카펫 yellow, 지역아동센터 care, 자동차검사소 inspection"},
       query:{...query,description:"시설명, 도로명 또는 동 이름의 일부. 생략하면 오산 전역. 개인 주소는 입력하지 마세요."}},
      ["kind"],localServices),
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
          start:item.start,end:item.end,applyFrom:item.apply_from,deadline:item.deadline_at ?? item.deadline,
          asOf:item.reference_date ?? item.checked_at,checkedAt:item.checked_at,source:item.source,url:app+calendarPath(state,today,item.id)})),
          d+(long?" · 휴관일과 실제 회차는 상세 일정에서 확인하세요.":" · 접수와 행사 날짜를 구분하세요."),calendarPath(state,today));
      }),
    define("osan_osaek_pay","오산 오색전 가맹점 명부에서 상호·동·업종을 찾습니다. 영업 여부나 결제 성공을 보장하지 않습니다.",
      {query:{...query,description:"상호·동 이름·업종의 일부. 집 주소나 위치 정보는 제외하세요."}},["query"],async ({query},signal)=>{
        const data=await read<PayFeed & {stale:boolean;archived:boolean}>("/api/osaek-pay",300,signal);
        if (!validWhen(data.asOf) || data.asOf>seoulDay(new Date()).date) return unavailable();
        const older=data.stale || data.asOf<seoulDay(new Date()).date;
        const found=filterStores(indexStores(data.items),{...initialFilter,text:query});
        const rows=found.map(({shop:{name,address,industry},category})=>({name,address,industry,category,
          asOf:data.asOf,stale:older}));
        return reply(rows,`경기도 오색전 명부 · ${data.asOf} 조회${older?" · 이전 명부":data.archived?" · 당일 검토본":""}. 상호와 주소를 함께 확인하세요. 목록에 없어도 결제 불가로 단정할 수 없습니다.`,"#osaek-pay");
      }),
    define("osan_jobs","오산의 채용 공고를 접수 기간과 함께 찾습니다. 접수 중인 공고와 접수 예정 공고를 구분합니다.",
      {query:{...query,description:"직무나 채용 기관 이름의 일부. 생략하면 전체 공고."},
        category:{type:"string",enum:["공공","교육·보육","민간"],description:"원하는 채용 분야. 생략하면 전체."}},[],
      async ({query,category},signal)=>{
        const data=await read<CityJobs & {reviewedAt?:string}>("/api/jobs",60,signal);
        const rows=currentJobs([],data.items,Date.now()).filter(({job})=>
          (!query || match(job.title,query) || match(job.employer,query)) && (!category || category===job.category))
          .map(({job,upcoming})=>({
            title:job.title,employer:job.employer,category:job.category,start:job.start,end:job.end,
            status:upcoming?"접수 예정":"접수 기간",posted:job.posted,jobabaDate:job.jobaba?.date,
            checkedAt:job.jobaba ? job.jobaba.checkedAt??null : data.reviewedAt,url:job.url,
          }));
        if (!rows.length && data.partial) return reply([],"일부 채용 자료를 불러오지 못했습니다. 공고 목록을 다시 확인하세요.","#jobs","unavailable");
        return reply(rows,(data.partial?"일부 공고가 빠질 수 있습니다. ":"")+
          "게시일과 잡아바 기준일을 구분하세요. 마감 시각과 지원 방법은 개별 공고에서 확인하세요.","#jobs");
      }),
    define("osan_cctv","오산에서 볼 수 있는 교통 CCTV 지점을 조회합니다. 지점 주소를 열면 영상 화면으로 연결됩니다.",
      {query:{...query,description:"도로·교차로·지점명 또는 행정동. 생략하면 모든 공개 지점."}},[],async ({query})=>{
        const rows=cameras.items.filter(c=>!query || [c.name,c.road,c.dong].some(v=>match(v,query)))
          .map(c=>({name:c.name,road:c.road,dong:c.dong,provider:c.provider,checkedAt:cameras.checkedAt,url:app+cameraHash(c)}));
        return reply(rows,`${cameras.checkedAt} 지점 목록 기준. 관측이나 영상의 실시간 재생 여부와는 다릅니다.`,"#traffic");
      }),
    define("osan_traffic","오산의 최근 10분 미만 도로명별 양방향 평균 소통 상태를 조회합니다. 관측이 없으면 상태를 추정하지 않습니다.",
      {road:{...query,description:"도로 이름의 일부. 생략하면 평균 속도가 낮은 도로부터 20곳."}},[],async ({road},signal)=>{
        const traffic=await read<RoadFeed>("/api/traffic",30,signal);
        if (!isTrafficFresh(traffic)) return reply([],"최근 10분 미만의 관측 자료가 없습니다. CCTV 지점은 따로 볼 수 있습니다.","#traffic","unavailable");
        const rows=traffic.roads.flatMap(({road:name,speed})=>{
          const status=trafficStyle(name,speed);
          return status && (!road || match(name,road)) ? [{road:name,condition:status.label}] : [];
        });
        return reply(rows,`국가교통정보센터 · 가장 이른 관측 ${traffic.fetchedAt} · 도로명별 양방향 평균`,"#traffic");
      }),
  ];
}
