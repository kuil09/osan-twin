import { plusDays, type MealSchool } from "@/lib/school-meals";

export type SchoolWeek = { from: string; to: string };
export type SchoolClass = {
  year: number;
  course: string | null;
  grade: string;
  className: string | null;
  major: string | null;
  track: string | null;
  room: string | null;
};
export type SchoolPeriod = { date: string; period: number; subject: string | null };
export type SchoolTimetable = SchoolClass & { periods: SchoolPeriod[] };
// Each endpoint can succeed independently. [] means NEIS returned no rows,
// null means unavailable or inapplicable. Neither indicates a day off.
export type SchoolClassResult = SchoolWeek & {
  source: "neis" | "school-link";
  classes: SchoolClass[] | null;
  timetables: SchoolTimetable[] | null;
  majors: string[] | null;
};

// NEIS sometimes puts an all-day event in period 1 (or every period).
// Only exact event names are separated. Never erase lessons on the same
// day or infer a closure from an empty subject.
const dayEvent = /^(?:신정|새해첫날|설날(?:전날|다음날)?|삼일절|어린이날|현충일|부처님오신날|광복절|추석(?:전날|다음날)?|개천절|한글날|성탄절|크리스마스|(?:임시|대체)?공휴일|(?:재량|토요|학교장재량|개교기념)?휴업일|개교기념일|일요일|(?:봄|여름|겨울|학년말)방학|졸업식|종업식|개학식|입학식|시업식|방학식)$/;

export function schoolDayPlan(periods: SchoolPeriod[], date: string) {
  const events = new Set<string>();
  const lessons = new Map<number, (string | null)[]>();
  for (const row of periods) {
    if (row.date !== date) continue;
    if (row.subject && dayEvent.test(row.subject.replace(/\s/g,""))) {
      events.add(row.subject);
      continue;
    }
    if (!lessons.has(row.period)) lessons.set(row.period, []);
    lessons.get(row.period)!.push(row.subject);
  }
  return { events: [...events], lessons };
}

export function schoolWeek(today: string, week: 0 | 1): SchoolWeek {
  const weekday = new Date(today).getUTCDay() || 7;
  const from = plusDays(today, 1 - weekday + week * 7);
  return { from, to: plusDays(from, 6) };
}

export function schoolYear(date: string) {
  return Number(date.slice(0, 4)) - (date.slice(5, 7) < "03" ? 1 : 0);
}

export function timetableService(school: MealSchool) {
  if (school.name.endsWith("초등학교")) return "elsTimetable";
  if (school.name.endsWith("중학교")) return "misTimetable";
  if (school.name.endsWith("고등학교")) return "hisTimetable";
  if (school.name === "성심학교") return "spsTimetable";
  throw Error("Unsupported school");
}

type Row = Record<string, unknown>;

export function checkNeisSchool(row: Row, school: MealSchool) {
  if (row.ATPT_OFCDC_SC_CODE !== "J10" || row.SD_SCHUL_CODE !== school.code || row.SCHUL_NM !== school.name) {
    throw Error("Unexpected NEIS school");
  }
}

function label(value: unknown) {
  if (value == null) return null;
  if (typeof value !== "string" || value.length > 200) throw Error("Invalid NEIS label");
  const text = value.trim();
  return !text || text === "null" ? null : text;
}

function schoolClass(row: Row, school: MealSchool, year: number): SchoolClass {
  checkNeisSchool(row, school);
  const grade = label(row.GRADE);
  if (row.AY !== String(year) || !grade || !/^\d{1,2}$/.test(grade)) throw Error("Invalid NEIS class");
  return {
    year, grade,
    course: label(row.SCHUL_CRSE_SC_NM),
    className: label(row.CLASS_NM),
    major: label(row.DDDEP_NM),
    track: label(row.ORD_SC_NM),
    room: label(row.CLRM_NM),
  };
}

const order = new Intl.Collator("ko", { numeric: true });

function byClass(a: SchoolClass, b: SchoolClass) {
  return a.year - b.year ||
    order.compare(a.course ?? "", b.course ?? "") ||
    order.compare(a.grade, b.grade) ||
    order.compare(a.track ?? "", b.track ?? "") ||
    order.compare(a.major ?? "", b.major ?? "") ||
    order.compare(a.className ?? "", b.className ?? "") ||
    order.compare(a.room ?? "", b.room ?? "");
}

export function schoolClasses(rows: Row[], school: MealSchool, year: number): SchoolClass[] {
  return rows.map(row => schoolClass(row, school, year)).sort(byClass);
}

export function schoolMajors(rows: Row[], school: MealSchool): string[] {
  const names = new Set<string>();
  for (const row of rows) {
    checkNeisSchool(row, school);
    const name = label(row.DDDEP_NM);
    if (name) names.add(name);
  }
  return [...names].sort(order.compare);
}

export function schoolLessonDate(row: Row, range: SchoolWeek) {
  const raw = row.ALL_TI_YMD;
  if (typeof raw !== "string" || !/^\d{8}$/.test(raw)) throw Error("Invalid NEIS day");
  const date = raw.slice(0, 4) + "-" + raw.slice(4, 6) + "-" + raw.slice(6);
  if (date < range.from || date > range.to || plusDays(date, 0) !== date || row.AY !== String(schoolYear(date))) {
    throw Error("Invalid NEIS week");
  }
  return date;
}

export function schoolTimetables(rows: Row[], school: MealSchool, week: SchoolWeek): SchoolTimetable[] {
  const groups = new Map<string, { item: SchoolClass; periods: Map<string, SchoolPeriod> }>();
  for (const row of rows) {
    const date = schoolLessonDate(row, week);
    const item = schoolClass(row, school, schoolYear(date));
    const period = label(row.PERIO);
    if (!period || !/^\d{1,2}$/.test(period) || Number(period)===0) throw Error("Invalid NEIS period");
    // A room can differ from the homeroom. In special education CLASS_NM
    // may be null. Never infer it or combine rows across courses or majors.
    const key = JSON.stringify(item);
    let timetable = groups.get(key);
    if (!timetable) {
      timetable = { item, periods: new Map() };
      groups.set(key, timetable);
    }
    // The raw NEIS count includes identical records. Collapse them only
    // after completeness checks, preserving distinct electives in a period.
    const lesson = { date, period: Number(period), subject: label(row.ITRT_CNTNT) };
    timetable.periods.set(JSON.stringify(lesson), lesson);
  }
  return [...groups.values()].map(({ item, periods }) => ({
    ...item,
    periods: [...periods.values()].sort((a, b) => a.date.localeCompare(b.date) || a.period - b.period),
  })).sort(byClass);
}
