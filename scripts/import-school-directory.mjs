// Official NEIS API only. Run at school-year rollover and when a school changes.
// node --experimental-strip-types scripts/import-school-directory.mjs [--write]
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { mealSchools } from "../src/lib/school-meals.ts";
import { civicPlaces } from "../src/lib/map/civic-places.ts";

const file = new URL("../src/lib/school-directory.json", import.meta.url);
const links = JSON.parse(readFileSync(new URL("../src/lib/map/civic-links.json", import.meta.url)));
const locations = new Map(civicPlaces.filter(([kind]) => kind === "school")
  .flatMap(([, name, address]) => name.split(" · ").map(label => [label, address])));
const cities = /^경기도\s+오산시\s+/;
const collator = new Intl.Collator("ko", { numeric:true });

function day(raw) {
  if (typeof raw !== "string" || !/^\d{8}$/.test(raw)) return null;
  const iso = raw.replace(/^(\d{4})(\d\d)(\d\d)$/, "$1-$2-$3");
  return Number.isFinite(Date.parse(iso)) && new Date(iso).toISOString().startsWith(iso) ? iso : null;
}
function host(value) {
  if (typeof value !== "string" || !value.trim()) return "";
  try { return new URL(value.trim().replace(/^(?!https?:\/\/)/i, "https://")).hostname; }
  catch { return ""; }
}
function road(value) {
  return value?.trim().split(/[(,]/)[0].replace(/\s+/g,"");
}
function label(raw) {
  if (raw == null || raw === "null" || raw === "") return "";
  if (typeof raw !== "string" || raw.length > 65 || /[<>\r\n@]|01[016789][- .]?\d{3,4}[- .]?\d{4}/.test(raw))
    throw Error("학교 등록정보 형식을 확인하세요.");
  return raw.trim();
}

export function localSchools(records, schools=mealSchools) {
  const known = new Map(schools.map(s => [s.code, s]));
  const found = new Map();
  for (const r of records) {
    if (r?.ATPT_OFCDC_SC_CODE !== "J10") throw Error("교육청이 다릅니다.");
    const code = r.SD_SCHUL_CODE?.trim();
    if (!cities.test(r.ORG_RDNMA?.trim())) continue;
    if (!code && r.SCHUL_NM?.includes("개교예정")) continue;
    const school = known.get(code);
    if (!school || school.name !== r.SCHUL_NM || found.has(code)) throw Error("오산 학교 코드·명칭·중복을 대조하세요.");
    const {name, url} = school;
    const homepage = links.find(link=>link.name===name)?.url;
    if (!locations.has(name) || road(locations.get(name)) !== road(r.ORG_RDNMA))
      throw Error(name+"의 나이스와 지도 주소가 다릅니다.");
    if (!host(homepage) || host(r.HMPG_ADRES) !== host(homepage) || host(url) !== host(homepage))
      throw Error(name+"의 공식 홈페이지와 주간 식단 도메인을 대조하세요.");
    const sector = r.FOND_SC_NM;
    const kind = r.SCHUL_KND_SC_NM;
    if (!["공립","국립","사립"].includes(sector) || (kind !== "특수학교" && !name.endsWith(kind)) ||
        !["초등학교","중학교","고등학교","특수학교"].includes(kind)) throw Error(name+"의 학교 분류가 다릅니다.");
    const phone = r.ORG_TELNO?.trim().split(",")[0].trim();
    const track = label(r.HS_SC_NM);
    found.set(code, { name, code, kind, sector,
      ...(track ? {track} : {}),
      ...(/^031-\d{3,4}-\d{4}$/.test(phone) ? {phone} : {}),
      founded:day(r.FOND_YMD), loaded:day(r.LOAD_DTM) });
  }
  if (known.size !== schools.length || found.size !== known.size)
    throw Error("오산 학교가 누락되었습니다. 개교·이전과 허용 목록을 확인하세요.");
  return schools.map(s=>found.get(s.code));
}

export function roomGroups(rows, year) {
  const groups = new Map();
  for (const r of rows) {
    const room = label(r.CLRM_NM);
    const grade = label(r.GRADE);
    if (r.AY !== String(year) || !/^[12]$/.test(r.SEM) || !/^\d{1,2}$/.test(grade) || !room)
      throw Error("학년도·학기·강의실을 대조하세요.");
    const sem = Number(r.SEM);
    const course = label(r.SCHUL_CRSE_SC_NM);
    const major = label(r.DDDEP_NM);
    const track = label(r.ORD_SC_NM);
    const key = JSON.stringify([sem,course,grade,track,major]);
    if (!groups.has(key)) groups.set(key,{ sem, grade, course, track, major, rooms:new Set() });
    groups.get(key).rooms.add(room);
  }
  return [...groups].sort(([a],[b])=>collator.compare(a,b))
    .map(([,g])=>({...g,rooms:[...g.rooms].sort(collator.compare)}));
}

async function readService(service, key, school, year) {
  const rows=[];
  let total;
  for (let i=1;i<=6;i++) {
    const url=new URL("https://open.neis.go.kr/hub/"+service);
    url.search=new URLSearchParams({
      KEY:key, Type:"json", ATPT_OFCDC_SC_CODE:"J10", pIndex:String(i), pSize:"1000",
      ...(school ? {SD_SCHUL_CODE:school.code} : {}), ...(year ? {AY:String(year)} : {}),
    });
    let payload;
    try {
      const res=await fetch(url,{redirect:"error",signal:AbortSignal.timeout(15000)});
      if (!res.ok) throw Error();
      payload=await res.json();
    } catch { throw Error(service+" 응답을 확인하세요."); }
    if (i===1 && payload?.RESULT?.CODE==="INFO-200" && !payload[service]) return [];
    const head = payload?.[service]?.[0]?.head;
    const count=head?.[0]?.list_total_count;
    const page=payload?.[service]?.[1]?.row;
    if (payload?.RESULT || head?.[1]?.RESULT?.CODE!=="INFO-000" || !Number.isSafeInteger(count) || count < 1 ||
        (total!=null && total!==count) || !Array.isArray(page) || page.length!==Math.min(1000,count-rows.length))
      throw Error(service+" 자료가 완전하지 않습니다.");
    if (school && page.some(r=>r.ATPT_OFCDC_SC_CODE!=="J10" || r.SD_SCHUL_CODE!==school.code || r.SCHUL_NM!==school.name))
      throw Error("학교 식별자가 일치하지 않습니다.");
    rows.push(...page);
    if (rows.length===count) return rows;
    total=count;
  }
  throw Error("나이스 학교 페이지 상한을 확인하세요.");
}

async function collect() {
  const args=process.argv.slice(2);
  if (args.length && (args.length > 1 || args[0] !== "--write")) throw Error("지원 인자 --write");
  const key=process.env.NEIS_API_KEY?.trim();
  if (!key || /^sample/i.test(key)) throw Error("정식 나이스 서버 키가 필요합니다.");
  const asOf=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul"}).format(new Date());
  const year=Number(asOf.slice(0,4)) - Number(asOf.slice(5,7)<"03");
  const schools=localSchools(await readService("schoolInfo",key));
  for (const s of schools) {
    if (s.kind==="고등학교") {
      const rows=await readService("schulAflcoinfo",key,s);
      s.tracks=[...new Set(rows.map(r=>label(r.ORD_SC_NM)).filter(Boolean))].sort(collator.compare);
    }
    if (s.kind==="고등학교" || s.kind==="특수학교")
      s.rooms=roomGroups(await readService("tiClrminfo",key,s,year),year);
  }
  const snapshot={asOf,year,schools};
  console.log({asOf,year,schools:schools.length,phones:schools.filter(s=>s.phone).length,
    tracks:schools.filter(s=>s.tracks?.length).length,rooms:schools.filter(s=>s.rooms?.length).length});
  if (args.includes("--write")) writeFileSync(file,JSON.stringify(snapshot,null,2)+"\n");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href===import.meta.url) {
  collect().catch(e=>{
    console.error(e instanceof Error && /[가-힣]/.test(e.message) && !e.message.includes("http") ? e.message : "교육 정보 검증 실패");
    process.exitCode=1;
  });
}
