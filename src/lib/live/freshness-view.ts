import type { PublisherChecks } from "./publisher-check";
import { DAY_MS, seoulDay } from "@/lib/service-day";
import { TRAFFIC_MAX_AGE } from "@/lib/live/traffic-time";
import { policy } from "@/lib/live/provider-budget";
import { fieldLabels } from "../../../scripts/portal-release-core.mjs";
import catalog from "@/lib/osan-catalog.json";
import jobs from "@/lib/live/jobaba-open.json";
import pay from "@/lib/live/osaek-reviewed.json";
import academies from "@/lib/live/academy-directory.json";
import { ACADEMY_FEE_DAYS, ACADEMY_REVIEW_DAYS } from "@/lib/academies";
import { PAY_REVIEW_DAYS } from "@/lib/live/osaek-directory";
import marts from "@/lib/map/marts.json";
import metro from "@/lib/map/osan-metro.json";
import rail from "@/lib/map/osan-rail.json";
import { benefits, benefitsCheckedOn } from "@/lib/benefits";

// Only enumerated labels and numbers may cross into the operator export.
// Never echo a row, provider text, caller data or an unrecognized error.
type State = "ok" | "waiting" | "attention" | "error";
type Item = {
  id:string; name:string; group:"정기 점검"|"생활 정보"|"교통"|"수동 검토";
  state:State; status:string; detail:string; count?:number;
  successAt?:number; attemptedAt?:number; observedAt?:number; retryAt?:number;
};
type Change = { id:string; name:string; kind:"changed"|"failed"; fields:string[] };
type Budget = { name:string; used:number; limit:number; period:"일"|"월" };
type Directory = "jobs"|"pay"|"academies"|"benefits";
type Summary = {
  publishers?:PublisherChecks; publisherFailures?:number;
  day?:string|number; saved?:number; successAt?:number; attemptedAt?:number; retryAt?:number;
  startedAt?:number; finishedAt?:number; partial?:boolean; medical?:boolean; calendar?:boolean; portalSuccessAt?:number;
  directories?:Partial<Record<Directory,string>>;
  portal?:{total:number; attempted:number; changes:Array<{id:string; kind:string; fields:string[]}>};
  status?:string; count?:number; expires?:number; bodyPresent?:boolean;
  partialCount?:number; partialExpires?:number; reason?:string;
  used?:number; until?:number; coverageDay?:string; checked?:number; successful?:number; timedOut?:number;
};
export type FreshnessRow = { id:string; metrics:Summary };
type Relay = { allowed?:number; used?:number; limit?:number; reason?:string; blocked?:string; timeoutAt?:string;
  count?:number; observedAt?:number; attemptedAt?:number; successAt?:number; retryAt?:number };
export type RelayStats = Partial<Record<"traffic"|"events",Relay|null>>;
const HOUR = 3600000;
const count = (n:unknown) => typeof n==="number" && Number.isSafeInteger(n) && n>=0 && n<=100_000_000 ? n : undefined;
const time = (n:unknown) => typeof n==="number" && Number.isSafeInteger(n) && n>0 && n<1e14 ? n : undefined;
const niceDate = (day:string) => day.replaceAll("-",".");
const sourceNames = { neis:"나이스", gg:"경기데이터드림", gov24:"정부24" };
const directoryNames = { jobs:"잡아바 채용", pay:"오색전 가맹점", academies:"학원·교습소", benefits:"정부24 생활 혜택" };
const directoryHours = { jobs:6, pay:24, academies:12, benefits:12 };
const lookup = (source:Record<string,string>, key?:string) => key && Object.hasOwn(source,key) ? source[key] : "";
const problem = {
  incomplete:"일부 자료만 받았습니다.", quota:"호출 한도에 도달했습니다.", denied:"제공기관이 요청을 거절했습니다.",
  unavailable:"제공기관에서 응답을 받지 못했습니다.", timeout:"응답 대기 시간을 넘겼습니다.", capacity:"저장 크기 제한을 넘겼습니다.",
  load:"목록을 검증하거나 저장하지 못했습니다.",
};
const waterTimeout = {
  "period-headers":"24시간 수위 자료의 첫 응답이 늦었습니다.",
  "period-body":"24시간 수위 자료의 전송이 끝나지 않았습니다.",
  "latest-headers":"최근 수위 한 건의 첫 응답이 늦었습니다.",
  "latest-body":"최근 수위 한 건의 전송이 끝나지 않았습니다.",
};
const failure = {
  quota:"월 한도에 도달했습니다.", timeout:"응답 대기 시간을 넘겼습니다.", network:"연결에 실패했습니다.",
  redirect:"제공기관의 주소 이동을 확인해야 합니다.", denied:"인증 또는 이용 권한을 확인하세요.",
  rate:"제공기관의 호출 제한이 적용됐습니다.", expired:"최근 10분 이내 관측이 없습니다.", upstream:"제공기관 응답을 확인해야 합니다.",
};

function changesFor(report?:Summary["portal"]):Change[] {
  if (!Array.isArray(report?.changes)) return [];
  return catalog.items.flatMap<Change>(({id,name})=>{
    const row = report.changes.find(c=>c?.id===id);
    if (!row) return [];
    const fields = Object.entries(fieldLabels).flatMap(([code,label])=>
      Array.isArray(row.fields) && row.fields.includes(code) ? [label] : []);
    return [{id,name,kind:row.kind==="changed"?"changed":"failed",fields}];
  });
}

function fallback(name:Directory, day:string) {
  if (name==="benefits") return niceDate(benefitsCheckedOn)+"에 검토한 혜택 "+benefits.length+"종의 기본 안내를 사용합니다.";
  const [date,days] = name==="pay" ? [pay.asOf,PAY_REVIEW_DAYS+1] : name==="jobs" ? [jobs.date,14] : [academies.asOf,ACADEMY_REVIEW_DAYS+1];
  const age = (Date.parse(day)-Date.parse(date))/DAY_MS;
  if (age<0 || age>=days) return "대체 자료의 사용 기간이 지났습니다.";
  return niceDate(date)+" 검토본을 사용할 수 있습니다." +
    (name!=="academies" || age===0 ? "" : age>ACADEMY_FEE_DAYS ? " 교습비와 휴원 정보는 제외합니다." : " 휴원 정보는 제외합니다.");
}

function directoryItem(id:Directory, row:Summary, outcome:string|undefined, day:string, now:number):Item {
  const base = {id,name:directoryNames[id],group:"생활 정보" as const};
  if (id==="pay" && pay.asOf===day)
    return {...base,state:"ok",status:"오늘 검토본",detail:"당일 확인한 명부가 있어 가맹점 전체 조회를 생략했습니다.",count:pay.items.length};
  const duration = directoryHours[id];
  const current = row.day===day;
  const old = !row.status && row.bodyPresent && time(row.saved);
  // v1 previously stored partial job feeds with a two-hour expiry.
  // A complete feed that crosses midnight may have a shorter visible lifetime.
  const legacyPartial = old && id==="jobs" && (row.expires??0)-old < 3*HOUR;
  const successAt = time(row.successAt) ?? (old && !legacyPartial ? old : undefined);
  const attemptedAt = time(row.attemptedAt) ?? time(row.saved);
  const next = time(row.retryAt) ?? (legacyPartial ? time(row.expires) : undefined);
  const retryAt = next && next>now ? next : undefined;
  const times = {attemptedAt,successAt,retryAt};
  const extra = fallback(id,day);
  const originCount=id==="jobs"?" 건수는 이번에 받은 오산 공고만 중복 없이 집계합니다.":"";
  if (outcome==="missing" && !current) return {...base,...times,state:"error",status:"연결 설정 필요",detail:extra};
  if (current && (row.status==="partial" || legacyPartial)) {
    const usable = (legacyPartial ? row.expires??0 : row.partialExpires??0)>now;
    return {...base,...times,state:"attention",status:usable?"일부만 수신":"부분 자료 만료",
      count:usable?count(row.partialCount):undefined,detail:"전체 목록을 받지 못했습니다. "+extra+originCount};
  }
  if (current && (row.status==="ok" || old) && (row.expires??0)>now && successAt && successAt<=now) {
    return {...base,...times,state:"ok",status:"공유 자료 유효",count:count(row.count),
      detail:"최대 "+duration+"시간, 오늘 자정까지 사용합니다. 이후 첫 조회나 정기 점검에서 갱신합니다."+originCount};
  }
  if (current && row.status==="error")
    return {...base,...times,state:"error",status:"갱신 실패",detail:(lookup(problem,row.reason)||"갱신하지 못했습니다.")+" "+extra};
  if (current && (row.status==="refreshing" || (!row.status && !row.bodyPresent && (row.expires??0)>now))) {
    const stuck = !attemptedAt || now-attemptedAt>3*60_000;
    return {...base,...times,state:stuck?"error":"waiting",status:stuck?"완료 기록 없음":"조회 중",
      retryAt:retryAt??time(row.expires),detail:extra};
  }
  return {...base,...times,state:outcome==="error"?"error":"waiting",
    status:outcome==="error"?"점검 실패":successAt?"유효기간 지남":"새 조회 대기",detail:extra};
}

function roadItem(id:"traffic"|"events", row:Relay|null|undefined, now:number, budgets:Budget[]):Item {
  const name = id==="traffic"?"도로 소통":"돌발·도로공사";
  const base = {id,name,group:"교통" as const};
  if (!row || count(row.used)==null || count(row.limit)==null || count(row.allowed)==null)
    return {...base,state:"error",status:"중계기 상태 조회 실패",detail:"원본 호출 없이 남은 한도와 관측 시각을 확인하지 못했습니다."};
  budgets.push({name,used:row.used!,limit:row.limit!,period:"월"});
  const observation = time(row.observedAt);
  const valid = observation && observation<=now && now-observation<TRAFFIC_MAX_AGE;
  const times = {observedAt:valid && id==="traffic"?observation:undefined,successAt:time(row.successAt),attemptedAt:time(row.attemptedAt),
    retryAt:(row.retryAt??0)>now ? time(row.retryAt) : undefined};
  const reason = lookup(failure,row.reason);
  const note = row.blocked==="pacing" ? "월 한도를 나눠 현재까지 "+row.allowed+"회만 허용합니다." :
    row.blocked==="quota" ? "월 한도를 확인하세요." : row.blocked==="disabled" ? "중계기 설정을 확인하세요." : "";
  const hold = row.blocked==="quota" || row.blocked==="disabled";
  if (valid) return {...base,...times,count:count(row.count),state:reason||hold?"attention":"ok",
    status:id==="events"?"10분 이내 목록 확인":"10분 이내 관측",detail:[id==="traffic"?"자료 수는 관측한 도로 구간 수입니다.":"자료 수는 받아온 돌발·공사 내역 수입니다. 위치와 내용이 있는 항목만 지도에 표시합니다.",reason,note].filter(Boolean).join(" ")};
  return {...base,...times,state:hold||reason?"error":"waiting",
    status:hold?"수집 중단":reason?"최근 관측 없음":row.blocked==="pacing"?"다음 배정 대기":"새 관측 대기",
    detail:[reason,note,"10분이 지난 관측은 지도에서 숨깁니다."].filter(Boolean).join(" ")};
}

const serviceNames = {
  gbisArrival:"경기버스 도착", gbisLocation:"경기버스 위치", tagoLocation:"국토부 버스 위치", tagoRoutes:"국토부 버스 노선",
  cameras:"교통 CCTV 목록", weather:"기상청 실황", air:"오산동 대기", water:"탑동대교 수위",
  clinic:"병의원 명부 첫 쪽", pharmacy:"약국 명부 첫 쪽",
};
type Service = keyof typeof serviceNames;
export type ServiceStats = Partial<Record<Service,Relay|null>>;
const busKeys:Service[] = ["gbisArrival","gbisLocation","tagoLocation","tagoRoutes"];
function serviceItem(key:Service, row:Relay|null|undefined, now:number, budgets:Budget[]):Item {
  const name = serviceNames[key];
  const id = key.replace(/[A-Z]/g,c=>"-"+c.toLowerCase());
  const bus = busKeys.includes(key);
  const camera = key==="cameras";
  const group = bus||camera?"교통" as const:"생활 정보" as const;
  const base = {id,name,group};
  const used = count(row?.used), limit = count(row?.limit), allowed = count(row?.allowed);
  if (!row || (key!=="water" && (used===undefined || limit===undefined)) || ((bus||camera) && allowed===undefined))
    return {...base,state:"error",status:"중계기 상태 조회 실패",detail:"저장된 집계를 읽지 못했습니다. 이 보고서는 제공기관에 추가로 요청하지 않습니다."};
  if (key!=="water") budgets.push({name,used:used!,limit:limit!,period:camera?"월":"일"});
  const retryAt = (row.retryAt??0)>now ? time(row.retryAt) : undefined;
  const spent = key!=="water" && used!+(camera?2:1)>limit!;
  const paced = (bus||camera) && !spent && used!+(camera?2:1)>allowed!;
  const pacingOnly = bus && paced && row.reason==="quota";
  const timeout = key==="water" && row.reason==="timeout" ? lookup(waterTimeout,row.timeoutAt) : "";
  const reason = pacingOnly ? "" : timeout || lookup(problem,row.reason);
  const note = [reason,spent ? (camera?"월":"일")+" 한도에 도달했습니다." :
    paced ? "다음 배정부터 다시 요청할 수 있습니다." : ""].filter(Boolean).join(" ");
  if (bus) {
    // The service budgets contain no stop or vehicle history. Calls do not imply success.
    const blocked = spent || !!reason;
    return {...base,retryAt,state:blocked?"error":paced||!used?"waiting":"ok",
      status:blocked?"추가 호출 보류":paced?"다음 배정 대기":!used?"오늘 호출 전":"호출량 집계",
      detail:[note,"일일 호출량만 집계합니다. 정류장별 도착·운행 여부는 포함하지 않습니다."].filter(Boolean).join(" ")};
  }
  const attemptedAt = time(row.attemptedAt);
  if (camera) {
    const recent = attemptedAt && attemptedAt<=now && now-attemptedAt<2*HOUR;
    const available = recent ? count(row.count) : undefined;
    const blocked = spent || !!reason;
    return {...base,attemptedAt,retryAt,count:available,
      state:blocked?(available?"attention":"error"):available?"ok":recent?"attention":"waiting",
      status:available?"재생 후보 있음":blocked?"목록 조회 중단":recent?"재생 후보 없음":paced?"다음 배정 대기":"목록 갱신 대기",
      detail:[note,"최근 두 시간 이내에 수신한 후보 수입니다. 영상 재생 여부는 해당 CCTV를 열 때 확인합니다."].filter(Boolean).join(" ")};
  }
  const past = (n?:number) => n && n<=now ? time(n) : undefined;
  const successAt = past(row.successAt);
  const observedAt = past(row.observedAt);
  const times = {attemptedAt,successAt,observedAt,retryAt};
  const medical = key==="clinic" || key==="pharmacy";
  const age = now-((medical?successAt:observedAt)??0);
  const ageLimit = (medical?12:key==="weather"?2:key==="air"?3:1)*HOUR;
  const local = seoulDay(new Date(now));
  const outdatedWeather = key==="weather" && observedAt && local.minute>=40 &&
    seoulDay(new Date(observedAt)).date!==local.date;
  const expired = age>=ageLimit || outdatedWeather;
  const late = key==="water" && !expired && (age>=20*60_000 || !successAt || now-successAt>=10*60_000);
  if (medical && (row.reason==="incomplete" || count(row.count)===0)) {
    return {...base,...times,count:count(row.count),state:"attention",
      status:row.count===0?"첫 쪽 0건":"명부 일부 누락",
      detail:"오산시 전체 명부를 갱신할 수 없습니다. 첫 쪽 수신 건수와 제공처의 총건수, 기관 코드, 좌표를 대조하세요."};
  }
  const detail = medical?"수신 건수는 오산 주소로 확인한 첫 쪽 기준입니다. 전체 명부와 개별 운영시간 반영은 별도로 검증합니다. 한도는 네 쪽의 합계입니다.":
    key==="water"?"관측이 20분 지나면 지연으로 표시하고 1시간 지나면 숨깁니다. 건수는 저장된 수위 표본 수입니다.":
    key==="weather"?"오산시청 실황은 2시간이 지나거나 전날 자료가 0시 40분을 넘기면 제외합니다. 한도는 예보를 포함한 일곱 격자 합계입니다.":
    "오산동 측정소에서 미세먼지나 초미세먼지 농도를 제공한 시각입니다. 3시간이 지나면 점검합니다.";
  const hasStamp = medical?successAt:observedAt;
  return {...base,...times,count:medical || (successAt && key==="water")?count(row.count):undefined,
    state:note?(expired?"error":"attention"):!hasStamp?"waiting":expired?(medical?"waiting":"attention"):late?"attention":"ok",
    status:note?(expired?"갱신 실패":"직전 자료 보유"):!hasStamp?(successAt?"관측 시각 대기":"조회 기록 대기"):
      expired?(medical?"보관 기간 지남":"지난 관측"):late?"수위 갱신 지연":medical?"첫 쪽 수신":"최근 관측",
    detail:[note,detail].filter(Boolean).join(" ")};
}

// Use the first excluded Seoul day. Upstream success alone cannot renew
// the reviewed fallback files or extend existing share links.
function archiveItem(day:string, id:"jobs"|"pay"|"academy", name:string, reviewed:string, days:number):Item {
  const cutoff = (n:number)=>niceDate(new Date(Date.parse(reviewed)+n*DAY_MS).toISOString().slice(0,10));
  const age = (Date.parse(day)-Date.parse(reviewed))/DAY_MS;
  const left = days-age;
  const late = left<=0 || age<0;
  const fees = id==="academy" && age>=ACADEMY_FEE_DAYS+1-3;
  const notice = id==="academy" ?
    " 휴원 정보는 검토 당일만, 교습비는 "+cutoff(ACADEMY_FEE_DAYS+1)+" 0시 전까지만 예비 목록에 포함합니다." : "";
  const end = id==="jobs" ? "대체 자료로 사용하지 않습니다." :
    "예비 목록과 공유 링크를 중단합니다. 원본 조회는 계속됩니다.";
  return {
    id:id+"-archive",group:"수동 검토",name,
    state:late?"error":left<=3 || fees?"attention":"ok",
    status:age<0?"검토일 오류":late?"사용 기한 지남":left<=3?"교체 임박":
      fees?(age>ACADEMY_FEE_DAYS?"교습비 제외":"교습비 제외 임박"):"사용 가능",
    detail:niceDate(reviewed)+" 검토본입니다. "+cutoff(days)+" 0시부터 "+end+notice,
  };
}

function reviewItems(day:string):Item[] {
  const month = day.slice(0,7);
  const shops = marts.filter(m=>m.closedWednesdays?.length);
  const absent = shops.filter(m=>!Object.hasOwn(m.closureCalendar??{},month));
  return [{
    id:"mart-calendar",group:"수동 검토",name:"대형마트 월별 휴점일",
    state:absent.length?"attention":"ok",status:absent.length?"공식 일정 대조 필요":"이번 달 확인",
    detail:absent.length ? absent.map(m=>m.name).join(" · ")+"은 "+month+" 월별 공지 확인 전입니다. 정기 휴무는 예정으로 표시합니다." :
      month+" 월별 공지와 대조했습니다.",
  },
  archiveItem(day,"jobs","잡아바 예비 목록",jobs.date,14),
  archiveItem(day,"pay","오색전 예비 목록·공유",pay.asOf,PAY_REVIEW_DAYS+1),
  archiveItem(day,"academy","학원 예비 목록·공유",academies.asOf,ACADEMY_REVIEW_DAYS+1),
  {
    id:"station-calendar",group:"수동 검토",name:"오산역 시간표",
    state:[metro,rail].some(data=>Date.parse(day)-Date.parse(data.asOf)>=90*DAY_MS)?"attention":"ok",
    status:"운행 개정 공지 대조",detail:"전철 "+niceDate(metro.asOf)+" · 일반열차 "+niceDate(rail.asOf)+
      " 기준입니다. 개정 공지가 나오면 검토 후 교체합니다. 기준일이 90일 지나면 점검을 권합니다.",
  }];
}

const publisherNames:Record<keyof PublisherChecks,string> = {
  "city-blog":"오산시 블로그", "mayor-blog":"오산시장 블로그", "mp-blog":"국회의원 블로그",
  "city-video":"오산시 유튜브", "culture-video":"오산문화재단 유튜브",
  "art-video":"오산시립미술관 유튜브", "mp-video":"국회의원 유튜브",
};

function morningFeeds(check:Summary, next:number, now:number):Item[] {
  return (Object.keys(publisherNames) as Array<keyof PublisherChecks>).map(key=>{
    const base={id:"feed-"+key,name:publisherNames[key],group:"정기 점검" as const};
    const row=check.publishers?.[key];
    const attemptedAt=time(row?.attemptedAt), successAt=time(row?.successAt);
    if(row?.status==="inactive") return {...base,state:"waiting",status:"임기 외",detail:"임기 중인 인물의 공식 채널만 확인합니다."};
    if(!row || !attemptedAt || attemptedAt>now) return {...base,state:"waiting",status:"정기 점검 대기",retryAt:next,
      detail:"다음 아침에 발행처의 공식 목록을 확인합니다."};
    const total=count(row.count);
    const ok=row.status==="ok" && total!==undefined && successAt && successAt<=now &&
      successAt>=attemptedAt-30*60_000;
    return {...base,attemptedAt,retryAt:next,successAt:successAt && successAt<=now?successAt:undefined,
      state:ok?(now-attemptedAt>26*HOUR?"attention":"ok"):"error",
      status:ok?"점검 당시 수신":row.status==="timeout"?"응답 시간 초과":"수신 실패",
      count:ok?total:undefined,
      detail:ok?"마지막 정기 점검에서 공개 기준을 통과한 글·영상 수입니다. 화면에서는 기간과 중복을 다시 확인합니다.":
        "마지막 정기 점검에서 목록을 검증하지 못했습니다. 새 글이 없다는 뜻은 아닙니다."};
  });
}

function withDirectory(item:Item, data:Summary, now:number):Item {
  const at=time(data.successAt), n=count(data.count);
  if (!at || at>now || !n || n>2000 || !data.bodyPresent) return item;
  const outdated=now-at>=12*HOUR;
  const newer=(item.successAt??0)>at;
  const failed=item.state==="error" || item.state==="attention";
  const note=newer ? "더 최근 첫 쪽은 아직 전체 명부에 반영되지 않았습니다." :
    failed ? item.status+"." : outdated ? "원본 수집 후 12시간이 지나 다음 조회에서 다시 대조합니다." :
      "진료·영업 여부는 기관이 등록한 요일별 시간으로 계산합니다.";
  return {...item,name:item.id==="clinic"?"병의원 명부":"약국 명부",count:n,successAt:at,
    state:failed && outdated?"error":failed || newer || outdated?"attention":"ok",
    status:outdated?"이전 전체 명부":newer?"새 명부 대조 중":failed?"직전 전체 명부":"전체 명부 반영",
    detail:"공유 저장한 오산시 전체 명부 기준입니다. "+note+" 한도는 네 쪽의 합계입니다."};
}

export function freshnessView(now:number, rows:FreshnessRow[]|null, relay:RelayStats|null, services?:ServiceStats|null) {
  const day = seoulDay(new Date(now)).date;
  const start = Date.parse(day+"T00:00:00+09:00");
  const budgets:Budget[] = [], items:Item[] = [];
  const byId = new Map(rows?.map(({id,metrics})=>[id,metrics]));
  const info = (id:string):Summary => byId.get(id)??{};
  const check = info("daily-data-check-v1");
  const current = check.day===day;
  const due = now>=start+6*HOUR+3*60_000;
  const last = time(check.startedAt);
  const running = current && !time(check.finishedAt);
  const overdue = !rows || (running ? !last || now-last>3*60_000 : !current && due);
  const next = start+5*HOUR+(current || due ? DAY_MS : 0);
  const changes = changesFor(check.portal);
  const changed = changes.filter(c=>c.kind==="changed").length;
  const failed = changes.length-changed;
  const missed = !rows || !check.portal || check.portal.total!==catalog.items.length;
  const pending = (Object.keys(directoryNames) as Directory[])
    .filter(id=>!["ok","reviewed"].includes(check.directories?.[id]??"")).map(id=>directoryNames[id]);
  if (check.medical===false) pending.push("병의원·약국 명부");
  if (check.calendar===false) pending.push("학사일정");
  if (failed || missed) pending.push("공공데이터포털");
  if (count(check.publisherFailures)) pending.push("공식 소식");
  const group = "정기 점검";
  items.push({
    id:"daily",group,name:"매일 오전 5시대 점검",attemptedAt:last,successAt:time(check.successAt),
    retryAt:next>now?next:undefined,
    state:overdue?"error":!current||running?"waiting":check.partial?"attention":"ok",
    status:!rows?"저장 기록 조회 실패":overdue?running?"완료 기록 없음":"오늘 실행 기록 없음":
      !current?"오늘 점검 대기":running?"진행 중":check.partial?"일부 점검 미완료":"점검 완료",
    detail:current && !running && check.partial && pending.length ?
      "점검 당시 "+pending.join(" · ")+" 확인을 마치지 못했습니다. 이후 갱신 여부는 각 항목에서 확인하세요." :
      "하루 한 번 생활 정보 네 목록과 의료 명부, 학사일정을 점검하고, 포털 배포 정보를 대조합니다. 최근 성공은 전체 학교의 일정까지 모두 확인한 시각입니다.",
  },{
    id:"releases",group,name:"공공데이터포털 배포 정보",successAt:time(check.portalSuccessAt),attemptedAt:last,
    state:failed||overdue?"error":changed?"attention":missed||running||!current?"waiting":"ok",
    status:missed?"비교 기록 없음":running?"지난 결과":failed?"대조 미완료":changed?"변경 검토 필요":!current?"지난 결과":"변경 없음",
    count:missed?undefined:catalog.items.length-failed,
    detail:missed?"자료 기준일과 배포 정보 점검일을 구분합니다.":
      "직전 대조 "+catalog.items.length+"건 중 변경 "+changed+"건, 확인 실패·보류 "+failed+"건입니다. 원본 파일은 검토 후 교체합니다.",
  });
  if (rows) {
    for (const id of Object.keys(directoryNames) as Directory[])
      items.push(directoryItem(id,info("public-directory-v1-"+id),current?check.directories?.[id]:undefined,day,now));
    const calendar = info("neis-school-calendar-v1");
    const checked = count(calendar.checked)??0, successful = count(calendar.successful)??0;
    const timedOut = Math.min(Math.max(0,checked-successful),count(calendar.timedOut)??0);
    const stamp = time(calendar.saved);
    const elapsed = stamp ? now-stamp : Infinity;
    const all = checked===48 && successful===48 && !!calendar.coverageDay;
    const legacy = !calendar.coverageDay;
    const former = !legacy && calendar.coverageDay!==day;
    const canWait = !overdue && (!current || running);
    const pending = !former && !legacy && checked<48 && canWait;
    items.push({
      id:"schools",group:"생활 정보",name:"나이스 학사일정",attemptedAt:checked?stamp:undefined,
      successAt:all ? stamp : undefined,
      state:elapsed>=48*HOUR?"error":former?(canWait?"waiting":"error"):
        !successful && (checked || !pending)?"error":
        successful<checked?"attention":pending?"waiting":all?"ok":"attention",
      status:elapsed>=48*HOUR?"유효한 조회 없음":former?(canWait?"오늘 점검 대기":"오늘 조회 누락"):!successful&&checked?"조회 실패":
        !checked&&!pending?"조회 기록 없음":legacy?"직전 순번만 기록":successful<checked?"일부 학교 조회 실패":pending?"나머지 학교 점검 대기":
        all?"48개교 확인":"일부 학교 점검 누락",
      count:former?0:successful,
      detail:(legacy?"직전 순번":former?"지난 점검":"오늘 48개교")+
        " 중 "+checked+"곳을 조회해 "+successful+"곳을 확인했습니다. "+
        (timedOut ? timedOut+"곳은 응답 대기 시간을 넘겼습니다. " : "")+"48시간 지난 일정은 숨깁니다.",
    });
    const alerts:Item[]=[];
    for (const id of Object.keys(policy) as Array<keyof typeof policy>) {
      const row = info("origin-budget-v1-"+id);
      const used = row.day===Math.floor(Date.parse(day)/DAY_MS)?count(row.used):0;
      const limit = policy[id];
      if (used!==undefined) budgets.push({name:sourceNames[id],used,limit,period:"일"});
      const paused = (row.until??0)>now;
      if (used===undefined || used>=limit || paused) alerts.push({
        id:"budget-"+id,name:sourceNames[id]+" 호출 한도",group:"생활 정보",state:"error",
        status:paused?"추가 호출 보류":used===undefined?"사용량 조회 실패":"일일 한도 도달",
        detail:"오산 트윈이 정한 한도입니다. 선예약 수량을 포함합니다.",
        retryAt:paused?time(row.until):used===undefined?undefined:start+DAY_MS,
      });
    }
    // The installed report accepts 32 rows. Keep all three budget
    // reasons visible even on the day each provider exhausts its limit.
    if (alerts.length===1) items.push(alerts[0]);
    if (alerts.length>1) items.push({
      id:"budget-alerts",name:"공공 API 호출 한도",group:"생활 정보",state:"error",status:"여러 기관 확인 필요",
      detail:alerts.map(row=>row.name.replace(" 호출 한도","")+" · "+row.status).join(", ")+".",
    });
  }
  for (const id of ["traffic","events"] as const) items.push(roadItem(id,relay?.[id],now,budgets));
  if (services!==undefined) {
    if (rows) items.push(...morningFeeds(check,next,now));
    for (const key of Object.keys(serviceNames) as Service[]) {
      const item=serviceItem(key,services?.[key],now,budgets);
      items.push(key==="clinic" || key==="pharmacy" ? withDirectory(item,info("medical-directory-v1-"+key),now) : item);
    }
  }
  items.push(...reviewItems(day));
  return {items,budgets,changes};
}
