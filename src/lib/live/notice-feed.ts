import type { DatedNotice } from "@/lib/life-timing";
import { scheduleCurrent, shiftSeoulDate } from "@/lib/incoming";
import type { MealSchool } from "@/lib/school-meals";
import verified from "./verified-notices.json";

export type Notice = DatedNotice & {
  id:string; title:string; source:string; category:string; url:string;
  published_at?:string; checked_at:string; summary:string; place?:string;
  dong?:string; audience?:string; benefit?:string; contact?:string;
  start?:string; end?:string; apply_from?:string; apply_at?:string; deadline?:string|null; deadline_at?:string;
  lat?:number; lon?:number;
};
// The centre's notices and its general childcare news use the same path.
// Accept one BoardID and one serial only. Discard paging and search state.
function childPost(url:URL) {
  if(url.origin!=="https://www.osanchild.or.kr" || url.pathname!=="/board/view.asp")return;
  const params=[...url.searchParams];
  const boards=params.filter(([key])=>key.toLowerCase()==="boardid");
  const serials=params.filter(([key])=>key.toLowerCase()==="sn");
  if(boards.length!==1 || boards[0][1]!=="0001" || serials.length!==1)return;
  const id=serials[0][1];
  if(/^\d{1,12}$/.test(id))return id;
}

export function noticeKey(value?:string|null) {
  if (!value) return "";
  try {
    const u=new URL(value);
    if(u.hostname==="www.osanchild.or.kr" && u.pathname==="/board/view.asp") {
      const id=childPost(u);
      return id ? "child-center:"+id : "";
    }
    if (u.hostname==="www.osanlibrary.go.kr" && u.searchParams.get("postIdx")) return "library:"+u.searchParams.get("postIdx");
    if (u.hostname==="www.osan.go.kr" && u.searchParams.get("bIdx")) return "city:"+u.searchParams.get("bIdx");
    if (u.hostname.endsWith(".goehs.kr") && /\/selectNttInfo\.do$/.test(u.pathname) && u.searchParams.get("nttSn"))
      return "school:"+u.hostname+":"+u.searchParams.get("nttSn");
    u.hash=""; u.searchParams.sort();
    return u.href;
  } catch { return ""; }
}

const privateOrExpired = /개인정보|명단|선정결과|합격|배정결과|채용|공시송달|입찰|징계|수납|징수|스쿨뱅킹|\*\*|@|\d{2,4}[- .]\d{3,4}[- .]\d{4}|\d{7,}|https?:|\.\.$|…$/;
function withheld(title:string) {
  const normalized=title.normalize("NFKC").replace(/[\u200B-\u200F\uFEFF]/g,"");
  const compact=normalized.replace(/\s/g,"");
  return privateOrExpired.test(normalized) || /개인정보|명단|선정(?:결과|자)|당첨(?:결과|자)|합격|배정결과|추첨결과|채용|입찰|모집완료|접수종료|&#|[가-힣][*○◯●][가-힣*○◯●]/.test(compact)
    || /01[016789]\D?\d{3,4}\D?\d{4}/.test(compact);
}

export const manualNotices: Notice[] = verified;
export const scheduleEndpoint = "https://open.neis.go.kr/hub/SchoolSchedule";

type School = Pick<MealSchool, "name" | "code">;
export type CalendarSchool = School & { lat: number; lon: number; dong: string };
export type Reviewed = { category?: string; place?: string; title: string; start?: string; end?: string | null };
export type ScheduleReply = {
  RESULT?: { CODE?: string };
  SchoolSchedule?: [
    { head: [{ list_total_count: number }, { RESULT: { CODE: string } }] },
    { row: Record<string, string>[] },
  ];
};

// The API URL is an internal source identity, never an API request or link.
// loadNeighborhood exposes only the official school and academic calendar links.
function sourceFor(code: string, day: string) {
  return `${scheduleEndpoint}?ATPT_OFCDC_SC_CODE=J10&SD_SCHUL_CODE=${code}&AA_YMD=${day.replaceAll("-", "")}`;
}

function dayOf(raw: string) {
  if (typeof raw !== "string" || !/^\d{8}$/.test(raw)) return;
  const day = raw.slice(0, 4) + "-" + raw.slice(4, 6) + "-" + raw.slice(6);
  if (Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day) return day;
}

// A daily winter break entry or a generic national holiday would duplicate
// the calendar on every map pin. Keep specific events (e.g. 겨울방학식).
const routine = /^(?:토요?|일요?|학교|공)?(?:휴업일|휴무일|휴일)$|^(?:겨울|여름|봄|가을|학년말|동계|하계)?방학(?:기간|중)?$|^(?:신정|설날?|추석|대체공휴일|어린이날|삼일절|광복절|개천절|한글날|성탄절|부처님오신날|현충일)$/;
const gradeFields = ["ONE", "TW", "THREE", "FR", "FIV", "SIX"];
const compact = (s: string) => s.normalize("NFKC").replace(/\s/g, "");

export function scheduleNotices(
  data: ScheduleReply, school: CalendarSchool, checked: string, from: string, to: string, reviewed: Reviewed[],
): Notice[] {
  if (data?.RESULT?.CODE === "INFO-200") return [];
  const head = data?.SchoolSchedule?.[0]?.head;
  const rows = data?.SchoolSchedule?.[1]?.row;
  if (!Array.isArray(rows) || head?.[1]?.RESULT?.CODE !== "INFO-000" || head[0]?.list_total_count !== rows.length) {
    throw Error("Incomplete NEIS schedule");
  }
  const known = reviewed.filter(item => item.category?.includes("학사일정") && item.place?.split(" (")[0] === school.name);
  const days = new Map<string, Map<string, Set<number>>>();
  for (const row of rows) {
    const date = dayOf(row.AA_YMD);
    if (!date || date < from || date > to || row.ATPT_OFCDC_SC_CODE !== "J10" ||
        row.SD_SCHUL_CODE !== school.code || row.SCHUL_NM !== school.name) throw Error("Unexpected school schedule");
    if (typeof row.EVENT_NM !== "string") continue;
    const title = row.EVENT_NM.normalize("NFKC").replace(/\s+/g, " ").trim();
    if (!title || title.length > 80 || withheld(title) || /[<>]|취소|연기|비공개/.test(title) || routine.test(compact(title))) continue;
    if (known.some(item => item.start && item.start <= date && date <= (item.end ?? item.start) &&
        compact(item.title).includes(compact(title)))) continue;

    const events = days.get(date) ?? new Map<string, Set<number>>();
    const grades = events.get(title) ?? new Set<number>();
    gradeFields.forEach((field, i) => { if (row[field + "_GRADE_EVENT_YN"] === "Y") grades.add(i + 1); });
    events.set(title, grades);
    days.set(date, events);
  }
  return [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, events]) => {
    const names = [...events.keys()];
    const summary = names.flatMap(name => {
      const grades = [...events.get(name)!].sort();
      return grades.length ? [`${name} · ${grades.join("·")}학년`] : [];
    }).join("\n");
    return {
      id: `neis-${school.code}-${date}`, title: school.name + " " + names.join(" · "), summary,
      source: "교육부·경기도교육청 나이스 학사일정", category: "학교 학사일정 (NEIS)",
      place: school.name, lat: school.lat, lon: school.lon, dong: school.dong,
      url: sourceFor(school.code, date), start: date, end: date, checked_at: checked,
    };
  });
}

export function isSchoolSchedule(item: Notice) {
  const match = /^neis-(\d{7})-(\d{4}-\d\d-\d\d)$/.exec(item.id);
  return !!match && match[2] === item.start && item.start === item.end &&
    item.url === sourceFor(match[1], match[2]) && item.category === "학교 학사일정 (NEIS)";
}

const reviewedKeys = new Map(manualNotices.map(row => [row.id, noticeKey(row.url)]));

export function currentNotices(items: Notice[], today: string) {
  const keys = new Set<string>();
  return items.filter(row => {
    const key = noticeKey(row.url);
    if (!key || keys.has(key) || !scheduleCurrent(row, today)) return false;
    // No legacy board snapshots, including title-only and closed registrations.
    if (!isSchoolSchedule(row)) {
      if (reviewedKeys.get(row.id) !== key || !row.published_at || row.published_at > today) return false;
      if (!row.end && !row.deadline && row.published_at < shiftSeoulDate(today, -14)) return false;
    }
    keys.add(key);
    return true;
  });
}
