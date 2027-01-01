import "server-only";
import { cached } from "@/lib/live/cache";
import {
  checkNeisSchool, schoolClasses, schoolLessonDate, schoolMajors, schoolTimetables, schoolYear, timetableService,
  type SchoolClassResult, type SchoolWeek,
} from "@/lib/school-classes";
import { plusDays, type MealSchool } from "@/lib/school-meals";
import { DAY_MS } from "@/lib/service-day";

type Service = ReturnType<typeof timetableService> | "classInfo" | "schoolMajorinfo";
type Row = Record<string, unknown>;
const pageSize = 1000;
// Bound both the provider budget and the wall time of a single dataset.
// Never publish the first few pages of a longer or changing result.
const maxPages = 10;
const minute = 60_000;

async function rowsFor(
  school: MealSchool, service: Service, key: string, query?: SchoolWeek | { AY: string },
  budget = { remaining: maxPages, signal: AbortSignal.timeout(9_000) },
): Promise<Row[]> {
  const range = query && "from" in query ? query : null;
  const filters = range ? {
    TI_FROM_YMD: range.from.replaceAll("-", ""), TI_TO_YMD: range.to.replaceAll("-", ""),
  } : query;
  const rows: Row[] = [];
  const seen = new Set<string>();
  let total: number | undefined;
  for (let page = 1; budget.remaining > 0; page++) {
    budget.signal.throwIfAborted();
    budget.remaining--;
    const url = new URL(`https://open.neis.go.kr/hub/${service}`);
    url.search = new URLSearchParams({
      KEY: key, Type: "json", pIndex: String(page), pSize: String(pageSize),
      ATPT_OFCDC_SC_CODE: "J10", SD_SCHUL_CODE: school.code, ...filters,
    }).toString();
    // The cache must not retain native errors containing the upstream URL.
    const data = await fetch(url, { cache: "no-store", redirect: "error", signal: budget.signal })
      .then(response => {
        if (!response.ok) throw Error();
        return response.json();
      }).catch(() => { throw Error("NEIS unavailable"); });
    if (page === 1 && data?.RESULT?.CODE === "INFO-200" && !data[service]) return [];
    const records = data?.[service];
    const head = records?.[0]?.head;
    const count = head?.[0]?.list_total_count;
    const batch: Row[] = records?.[1]?.row;
    if (data?.RESULT || !Array.isArray(records) || !Array.isArray(head) || head[1]?.RESULT?.CODE !== "INFO-000" ||
      !Number.isSafeInteger(count) || count < 0 || count - rows.length > pageSize * (budget.remaining + 1) ||
      (total !== undefined && total !== count) ||
      !Array.isArray(batch) || batch.length !== Math.min(pageSize, count - rows.length)) {
      throw Error("Incomplete NEIS result");
    }
    total = count;
    for (const row of batch) {
      checkNeisSchool(row, school);
      if (range) schoolLessonDate(row, range);
    }
    if (count > pageSize) {
      const keys = batch.map(row => JSON.stringify(row, Object.keys(row).sort()));
      if (keys.some(k => seen.has(k))) {
        // NEIS can publish multiple identical periods, including blank
        // subjects. Confirm a partial overlap using disjoint date windows.
        // Never retry a replayed page, a single day or non-dated metadata.
        if (!range || range.from === range.to || keys.every(k => seen.has(k)) ||
          budget.remaining * pageSize < count) throw Error("Unverifiable NEIS pages");
        const days = (Date.parse(range.to) - Date.parse(range.from)) / DAY_MS + 1;
        const split = plusDays(range.from, Math.floor(days / 2));
        const left = await rowsFor(school, service, key, { from: range.from, to: plusDays(split, -1) }, budget);
        if (left.length > count || count - left.length > pageSize * budget.remaining) {
          throw Error("Unverifiable NEIS split");
        }
        const right = await rowsFor(school, service, key, { from: split, to: range.to }, budget);
        if (left.length + right.length !== count) throw Error("Incomplete NEIS split");
        return left.concat(right);
      }
      for (const k of keys) seen.add(k);
    }
    rows.push(...batch);
    if (rows.length === total) return rows;
  }
  throw Error("Too many NEIS pages");
}

export async function loadSchoolClasses(school: MealSchool, week: SchoolWeek): Promise<SchoolClassResult> {
  const key = process.env.NEIS_API_KEY?.trim();
  if (!key || /^sample(?:[\s_-]*key)?$/i.test(key)) {
    return { ...week, source: "school-link", classes: null, timetables: null, majors: null };
  }

  const service = timetableService(school);
  // A Monday–Sunday week can straddle the March school-year boundary.
  const years = new Set([schoolYear(week.from), schoolYear(week.to)]);
  const [timetables, classes, majors] = await Promise.all([
    cached(`neis-week:${school.code}:${week.from}`, 30 * minute, async () => {
      const rows = await rowsFor(school, service, key, week);
      return schoolTimetables(rows, school, week);
    }).catch(() => null),
    Promise.all([...years].map(year =>
      cached(`neis-classes:${school.code}:${year}`, 12 * 60 * minute, async () =>
        schoolClasses(await rowsFor(school, "classInfo", key, { AY: String(year) }), school, year))
    )).then(results => results.flat()).catch(() => null),
    service === "hisTimetable" ? cached(`neis-majors:${school.code}`, 24 * 60 * minute, async () =>
      schoolMajors(await rowsFor(school, "schoolMajorinfo", key), school)
    ).catch(() => null) : null,
  ]);
  if (!timetables && !classes && !majors) throw Error("NEIS unavailable");
  return { ...week, source: "neis", timetables, classes, majors };
}
