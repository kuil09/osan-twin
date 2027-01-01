import { plusDays, type MealSchool } from "@/lib/school-meals";

export const schedulePageSize = 1000;
export type SchoolEvent = {
  start: string;
  end: string;
  title: string;
  grades: number[];
  course: string | null;
  shift: string | null;
};

export type SchoolCalendarResult = { from: string; to: string } & (
  | { source: "neis"; items: SchoolEvent[] }
  | { source: "school-link"; items: null }
);

type Row = Record<string, unknown>;
type Reply = {
  RESULT?: { CODE?: string };
  SchoolSchedule?: [
    { head: [{ list_total_count: number }, { RESULT: { CODE: string } }] },
    { row: Row[] },
  ];
};

const gradeFields = ["ONE", "TW", "THREE", "FR", "FIV", "SIX"];
const courses = new Set(["유치원", "유치부", "초등학교", "초등부", "중학교", "중학부", "고등학교", "고등부", "특수학교", "전공과"]);
const shifts = new Set(["주간", "야간"]);
const weekend = /^(?:토(?:요(?:일)?)?|일요(?:일)?|주말)(?:(?:휴업|휴무|휴교)일?|휴일)?$/;
const regularClosure = /^(?:학교)?(?:휴업일|휴무일|휴일)$/;
const cancelled = /취소|연기|미실시|비공개|개인정보|명단|선정(?:결과|자)|당첨(?:결과|자)|합격|배정결과|추첨결과|징계|공시송달|채용|입찰/;
const privateText = /[<>@*]|https?:|www\.|&#|(?:성명|학생명|주민번호|학번|연락처|전화번호)|[가-힣][○◯●❍〇xXoOᄋ][가-힣○◯●❍〇xXoOᄋ]|\d{2,4}\D?\d{3,4}\D?\d{4}|\d{6}[-. ]?\d{7}/;
const namedPerson = /(?:^|[\s(])(?!(?:신입생|신입|입학생|재학생|졸업생|전체|전교)\s)[가-힣]{2,4}\s*(?:학생|교사|선생님|학부모)(?:$|[)\s])|(?:학생|교사|선생님|학부모)\s*[:：]\s*[가-힣]{2,4}/;
const compact = (text: string) => text.normalize("NFKC").replace(/[\s\p{Cf}]/gu, "");

function publicTitle(row: Row, date: string) {
  if (typeof row.EVENT_NM !== "string") throw Error("Invalid NEIS event");
  const title = row.EVENT_NM.normalize("NFKC").replace(/\p{Cf}/gu, "").replace(/\s+/g, " ").trim();
  const key = compact(title);
  if (regularClosure.test(key) && [0, 6].includes(new Date(date).getUTCDay())) return;
  if (!key || /^(?:null|-+)$/i.test(key) || title.length > 80 || weekend.test(key) || cancelled.test(key) || privateText.test(key) ||
      namedPerson.test(title) || /(?:\.\.|…)$/.test(title) || /\d{7,}/.test(key)) return;
  // This field can qualify a title as cancelled. Never send its free text
  // to the browser, even for a legitimate public event.
  if (typeof row.EVENT_CNTNT === "string" && cancelled.test(compact(row.EVENT_CNTNT))) return;
  return title;
}

function eventDay(row: Row, school: MealSchool, from: string, to: string) {
  const day = row.AA_YMD;
  if (row.ATPT_OFCDC_SC_CODE !== "J10" || row.SD_SCHUL_CODE !== school.code || row.SCHUL_NM !== school.name ||
      typeof day !== "string" || !/^\d{8}$/.test(day)) throw Error("Unexpected NEIS school or date");
  const date = day.slice(0, 4) + "-" + day.slice(4, 6) + "-" + day.slice(6);
  if (date < from || date > to || !Number.isFinite(Date.parse(date)) || plusDays(date, 0) !== date) {
    throw Error("Invalid NEIS schedule day");
  }
  return date;
}

function courseLabel(value: unknown, allowed: Set<string>) {
  if (value != null && typeof value !== "string") throw Error("Invalid NEIS course");
  const name = typeof value === "string" ? value.trim() : "";
  return allowed.has(name) ? name : null;
}

export function neisSchedule(data: Reply, school: MealSchool, from: string, to: string): SchoolEvent[] {
  if (data?.RESULT?.CODE === "INFO-200" && data.SchoolSchedule === undefined) return [];
  const schedule = data?.SchoolSchedule;
  const head = schedule?.[0]?.head;
  const rows = schedule?.[1]?.row;
  if (data?.RESULT || !Array.isArray(schedule) || schedule.length !== 2 || !Array.isArray(head) ||
      head[1]?.RESULT?.CODE !== "INFO-000" || !Array.isArray(rows) || rows.length > schedulePageSize ||
      head[0]?.list_total_count !== rows.length) throw Error("Incomplete NEIS schedule");

  const daily = new Map<string, SchoolEvent>();
  for (const row of rows) {
    const date = eventDay(row, school, from, to);
    const title = publicTitle(row, date);
    if (!title) continue;
    const course = courseLabel(row.SCHUL_CRSE_SC_NM, courses);
    const shift = courseLabel(row.DGHT_CRSE_SC_NM, shifts);
    const key = JSON.stringify([date, compact(title), course, shift]);
    const event: SchoolEvent = daily.get(key) ?? { start: date, end: date, title, course, shift, grades: [] };
    gradeFields.forEach((field, i) => {
      const flag = row[field + "_GRADE_EVENT_YN"];
      // Middle and high schools mark unavailable grade slots with "*".
      // Only an explicit Y indicates participation.
      if (flag != null && flag !== "" && flag !== "*" && flag !== "Y" && flag !== "N") throw Error("Invalid NEIS grade flag");
      if (flag === "Y" && !event.grades.includes(i + 1)) event.grades.push(i + 1);
    });
    daily.set(key, event);
  }

  // Group like events even if other dates or events intervene in the API
  // order. A missing Saturday/Sunday is a gap, never an inferred holiday.
  const spans: SchoolEvent[] = [];
  const last = new Map<string, SchoolEvent>();
  for (const event of [...daily.values()].sort((a, b) => a.start.localeCompare(b.start))) {
    event.grades.sort((a, b) => a - b);
    const key = JSON.stringify([compact(event.title), event.course, event.shift, event.grades]);
    const previous = last.get(key);
    if (previous && plusDays(previous.end, 1) === event.start) previous.end = event.start;
    else {
      last.set(key, event);
      spans.push(event);
    }
  }
  return spans;
}
