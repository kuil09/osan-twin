// node --experimental-strip-types --test scripts/check-school-classes.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(id, context, next) {
    if (id === "server-only") return { url: "data:text/javascript,export{}", shortCircuit: true };
    if (id.startsWith("@/lib/")) return next(new URL("../src/" + id.slice(2) + ".ts", import.meta.url).href, context);
    if (id.endsWith(".json")) return { ...next(id, context), importAttributes: { type: "json" } };
    return next(id, context);
  },
});
const { GET } = await import("../src/app/api/school-classes/route.ts");
const { mealSchools, plusDays } = await import("../src/lib/school-meals.ts");
const {
  schoolDayPlan, schoolClasses, schoolMajors, schoolTimetables, schoolWeek, schoolYear, timetableService,
} = await import("../src/lib/school-classes.ts");

const find = name => mealSchools.find(s => s.name === name);
const elementary = find("가수초등학교");
const middle = find("오산중학교");
const high = find("경기오산소프트웨어고등학교");
const special = find("성심학교");
const week = { from: "2027-01-04", to: "2027-01-10" };
const noRows = { RESULT: { CODE: "INFO-200" } };
const rejected = { RESULT: { CODE: "ERROR-290", MESSAGE: "fixture-secret" } };

function identity(school) {
  return { ATPT_OFCDC_SC_CODE: "J10", SD_SCHUL_CODE: school.code, SCHUL_NM: school.name };
}

function classroom(school, extra) {
  return { ...identity(school), AY: "2026", GRADE: "1", CLASS_NM: "1", ...extra };
}

function lesson(school, extra) {
  return classroom(school, { ALL_TI_YMD: "20270104", PERIO: "1", ITRT_CNTNT: "국어", ...extra });
}

function payload(service, rows, total = rows.length) {
  return { [service]: [
    { head: [{ list_total_count: total }, { RESULT: { CODE: "INFO-000" } }] },
    { row: rows },
  ] };
}

const request = query => GET(new Request(`https://site.invalid/api/school-classes?${query}`));
const load = (school, offset = 0) => request(`school=${school.code}&week=${offset}`);

function mock(t, respond, now = "2027-01-03T15:00:00Z") {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
  t.after(() => { delete globalThis.osanOriginLanes; });
  process.env.NEIS_API_KEY = "fixture-secret";
  t.after(() => { delete process.env.NEIS_API_KEY; });
  const calls = [];
  t.mock.method(globalThis, "fetch", async (url, opts) => {
    const service = url.pathname.split("/").at(-1);
    const query = Object.fromEntries(url.searchParams);
    calls.push({ service, query, url, opts });
    return Response.json(respond(service, query));
  });
  return calls;
}

test("한국 월요일부터 일요일까지와 3월 학년도 경계를 독립적으로 계산한다", () => {
  assert.deepEqual(schoolWeek("2027-01-03", 0), { from: "2026-12-28", to: "2027-01-03" });
  assert.deepEqual(schoolWeek("2027-01-03", 1), week);
  assert.deepEqual(schoolWeek("2027-01-04", 0), week);
  assert.deepEqual(schoolWeek("2028-02-29", 0), { from: "2028-02-28", to: "2028-03-05" });
  assert.equal(schoolYear("2028-02-29"), 2027);
  assert.equal(schoolYear("2028-03-01"), 2028);
  const services = mealSchools.map(timetableService);
  for (const [service, count] of Object.entries({ elsTimetable: 27, misTimetable: 10, hisTimetable: 10, spsTimetable: 1 })) {
    assert.equal(services.filter(s => s === service).length, count);
  }
});

test("학교·교육청·학년도·수업일과 교시가 원장 및 조회 범위와 일치해야 한다", () => {
  for (const mismatch of [
    { ATPT_OFCDC_SC_CODE: "B10" }, { SD_SCHUL_CODE: middle.code }, { SCHUL_NM: middle.name },
  ]) {
    assert.throws(() => schoolMajors([{ ...identity(high), DDDEP_NM: "소프트웨어개발과", ...mismatch }], high));
    assert.throws(() => schoolClasses([classroom(elementary, mismatch)], elementary, 2026));
    assert.throws(() => schoolTimetables([lesson(elementary, mismatch)], elementary, week));
  }
  for (const mismatch of [
    { AY: "2027" }, { GRADE: null }, { PERIO: "1-3" }, { PERIO: "0" }, { ALL_TI_YMD: "20270103" },
    { ALL_TI_YMD: "20270111" }, { ALL_TI_YMD: "2027-01-04" }, { ITRT_CNTNT: {} },
  ]) assert.throws(() => schoolTimetables([lesson(elementary, mismatch)], elementary, week));
  assert.throws(() => schoolTimetables([lesson(elementary, { ALL_TI_YMD: "20270229" })], elementary,
    { from: "2027-02-28", to: "2027-03-01" }));
});

test("신정·토요휴업일·졸업식은 날짜별로 한 번만 보이고 실제 수업은 유지한다",()=>{
  const day="2027-01-01";
  const rows=["신정","신정","토요휴업일","졸업식","졸업식 준비","수학",null].map((subject,i)=>({date:day,period:i+1,subject}));
  const plan=schoolDayPlan(rows,day);
  assert.deepEqual(plan.events,["신정","토요휴업일","졸업식"]);
  assert.deepEqual([...plan.lessons],[[5,["졸업식 준비"]],[6,["수학"]],[7,[null]]]);
  assert.equal(schoolDayPlan(rows,"2027-01-02").lessons.size,0);
});

test("특수학교 0학년과 반 없는 시간표, 다른 과정·강의실, 한 교시의 여러 과목을 보존한다", () => {
  const base = { CLASS_NM: null, SCHUL_CRSE_SC_NM: "초등학교", CLRM_NM: "가" };
  const [kinder] = schoolClasses([classroom(special, { GRADE: "0", SCHUL_CRSE_SC_NM: "유치원" })], special, 2026);
  assert.equal(kinder.grade, "0");
  assert.equal(kinder.course, "유치원");
  const times = schoolTimetables([
    lesson(special, { ...base, PERIO: "2", ITRT_CNTNT: null }),
    lesson(special, { ...base, ITRT_CNTNT: "[기]의사소통" }),
    lesson(special, { ...base, ITRT_CNTNT: "[기]의사소통" }),
    lesson(special, { ...base, ITRT_CNTNT: "[기]신체활동" }),
    lesson(special, { ...base, CLRM_NM: "나", ITRT_CNTNT: "  " }),
    lesson(special, { ...base, SCHUL_CRSE_SC_NM: "중학교", ITRT_CNTNT: "[기]수학" }),
  ], special, week);
  assert.equal(times.length, 3);
  assert.ok(times.every(t => t.className === null));
  assert.deepEqual(times.find(t => t.course === "초등학교" && t.room === "가").periods, [
    { date: week.from, period: 1, subject: "[기]의사소통" },
    { date: week.from, period: 1, subject: "[기]신체활동" },
    { date: week.from, period: 2, subject: null },
  ]);
  assert.equal(times.find(t => t.room === "나").periods[0].subject, null);
});

test("키 생략·샘플, 미등록 학교, 중복 인자와 학년·반·날짜·위치 조건은 외부로 전달하지 않는다", async t => {
  const calls = mock(t, () => rejected);
  const code = elementary.code;
  for (const query of [
    "", "week=1", `school=${code}`, "school=1234567&week=0", `school=${code}&week=2`, `school=${code}&week=01`,
    ...["school=" + code, "week=0", "grade=1", "class=1", "date=20270104", "lat=37", "KEY=sample"]
      .map(extra => `school=${code}&week=0&${extra}`),
  ]) assert.equal((await request(query)).status, 400);
  for (const key of ["", " sample ", "sampleKey"]) {
    process.env.NEIS_API_KEY = key;
    assert.deepEqual(await (await load(elementary)).json(),
      { ...week, source: "school-link", classes: null, timetables: null, majors: null });
  }
  assert.equal(calls.length, 0);
});

test("가수초 1,232개 교시를 두 페이지로 받고 학급 선택·동시 요청·주간 전환에서 캐시를 구분한다", async t => {
  const all = Array.from({ length: 1232 }, (_, i) => lesson(elementary, {
    ALL_TI_YMD: plusDays(week.from, Math.floor(i / 308)).replaceAll("-", ""),
    GRADE: String(1 + Math.floor((i % 308) / 56)),
    CLASS_NM: String(1 + Math.floor((i % 56) / 7)),
    PERIO: String(1 + i % 7), ITRT_CNTNT: i % 3 ? null : "미술",
    OTHER_FIELD: "사용금지", TEACHER_NM: "사용금지", KEY: "fixture-secret",
  }));
  const calls = mock(t, (service, q) => {
    if (service === "classInfo") return payload(service, [classroom(elementary)]);
    if (q.TI_FROM_YMD === "20270111") {
      return payload(service, [lesson(elementary, { ALL_TI_YMD: "20270111", ITRT_CNTNT: null })]);
    }
    return payload(service, all.slice((+q.pIndex - 1) * 1000, +q.pIndex * 1000), all.length);
  });
  const [a, b] = await Promise.all([load(elementary), load(elementary)]);
  assert.match(a.headers.get("Cache-Control"), /s-maxage=300/);
  const data = await a.json();
  assert.deepEqual(await b.json(), data);
  assert.equal(data.source, "neis");
  assert.equal(data.classes.length, 1);
  assert.equal(data.majors, null);
  assert.equal(data.timetables.flatMap(t => t.periods).length, all.length);
  assert.equal(data.timetables.filter(t => t.className === "1").length, 6);
  assert.doesNotMatch(JSON.stringify(data), /사용금지|fixture-secret|TEACHER|SCHUL_NM/);
  assert.equal(calls.length, 3);
  assert.deepEqual(calls.filter(c => c.service === "elsTimetable").map(c => c.query.pIndex), ["1", "2"]);
  for (const { service, query, url, opts } of calls) {
    assert.equal(url.origin, "https://open.neis.go.kr");
    assert.equal(url.pathname, "/hub/" + service);
    assert.equal(opts.cache, "no-store");
    assert.equal(opts.redirect, "error");
    assert.ok(opts.signal instanceof AbortSignal);
    assert.deepEqual(query, {
      KEY: "fixture-secret", Type: "json", pSize: "1000", pIndex: query.pIndex,
      ATPT_OFCDC_SC_CODE: "J10", SD_SCHUL_CODE: elementary.code,
      ...(service === "classInfo" ? { AY: "2026" } : { TI_FROM_YMD: "20270104", TI_TO_YMD: "20270110" }),
    });
  }
  const next = await (await load(elementary, 1)).json();
  assert.equal(next.timetables[0].periods[0].subject, null);
  assert.equal(calls.length, 4);
  await load(elementary, 1);
  assert.equal(calls.length, 4);
  t.mock.timers.tick(30 * 60_000);
  await load(elementary, 1);
  assert.equal(calls.length, 5);
  assert.equal(calls.filter(c => c.service === "classInfo").length, 1);
});

test("같은 반 번호라도 학과·계열과 강의실이 다른 고교 수업을 구분하고 학과는 별도 캐시한다", async t => {
  const dept = { DDDEP_NM: "소프트웨어개발과", ORD_SC_NM: "공업계", CLRM_NM: "1" };
  const calls = mock(t, (service, q) => {
    if (service === "schoolMajorinfo") return payload(service, [{ ...identity(high), ...dept, LOAD_DTM: "20270101" }]);
    if (service === "classInfo") return payload(service, [classroom(high, dept)]);
    return payload(service, [dept, { ...dept, DDDEP_NM: "다른과" }, { ...dept, ORD_SC_NM: "다른계열" }]
      .map(d => lesson(high, { ...d, ALL_TI_YMD: q.TI_FROM_YMD })));
  });
  const data = await (await load(high)).json();
  assert.deepEqual(data.majors, ["소프트웨어개발과"]);
  assert.equal(data.timetables.length, 3);
  assert.equal(data.classes[0].major, "소프트웨어개발과");
  assert.equal(data.classes[0].track, "공업계");
  assert.equal(data.classes[0].room, "1");
  await load(high, 1);
  t.mock.timers.tick(12 * 60 * 60_000);
  await load(high, 1);
  assert.equal(calls.filter(c => c.service === "hisTimetable").length, 3);
  assert.equal(calls.filter(c => c.service === "classInfo").length, 2);
  assert.equal(calls.filter(c => c.service === "schoolMajorinfo").length, 1);
});

test("한국 자정까지의 CDN 수명과 2월~3월을 걸치는 주의 두 학년도를 검증한다", async t => {
  const calls = mock(t, (service, q) => {
    if (service === "classInfo") return payload(service, [classroom(middle, { AY: q.AY })]);
    return payload(service, [lesson(middle, { ALL_TI_YMD: "20280229", AY: "2027" }),
      lesson(middle, { ALL_TI_YMD: "20280302", AY: "2028" })]);
  }, "2028-02-29T14:59:36Z");
  const response = await load(middle);
  assert.match(response.headers.get("Cache-Control"), /s-maxage=24,/);
  const data = await response.json();
  assert.deepEqual(data.classes.map(row => row.year), [2027, 2028]);
  assert.deepEqual(data.timetables.map(row => row.year), [2027, 2028]);
  assert.equal(calls.filter(c => c.service === "misTimetable").length, 1);
  assert.equal(calls.length, 3);
});

test("정상 빈 결과, 인증 장애, 일부 자료만 가능한 경우를 구별하고 실패 응답을 캐싱하지 않는다", async t => {
  const calls = mock(t, (service, q) => {
    if (q.SD_SCHUL_CODE === special.code) return noRows;
    if (q.SD_SCHUL_CODE === high.code && service === "hisTimetable") return payload(service, [lesson(high, { ALL_TI_YMD: q.TI_FROM_YMD })]);
    return rejected;
  }, "2027-01-17T15:00:00Z");
  const empty = await (await load(special)).json();
  assert.deepEqual(empty.timetables, []);
  assert.deepEqual(empty.classes, []);
  assert.equal(empty.majors, null);
  assert.ok(calls.some(c => c.service === "spsTimetable"));
  const failure = await load(middle);
  assert.equal(failure.status, 503);
  assert.equal(failure.headers.get("Cache-Control"), "no-store");
  assert.doesNotMatch(await failure.text(), /fixture-secret|ERROR-290/);
  const blockedAt = calls.length;
  assert.equal((await load(high, 0)).status,503);
  assert.equal(calls.length, blockedAt);
  t.mock.timers.tick(15*60_000);
  const partial = await load(high, 0);
  assert.equal(partial.status, 200);
  assert.equal(partial.headers.get("Cache-Control"), "no-store");
  const data = await partial.json();
  assert.equal(data.classes, null);
  assert.equal(data.majors, null);
  assert.equal(data.timetables[0].periods[0].subject, "국어");
});

test("페이지 잘림·반복·총수 변경·한도 초과 시 불완전한 시간표 대신 정상 학급만 제공한다", async t => {
  const cases = ["short", "repeat", "changed", "missing", "limit", "wrong", "overlap", "wrong-first"];
  const schools = mealSchools.slice(4, 4 + cases.length);
  const calls = mock(t, (service, q) => {
    const index = schools.findIndex(s => s.code === q.SD_SCHUL_CODE);
    const school = schools[index];
    if (service === "classInfo") return payload(service, [classroom(school)]);
    const day = { ALL_TI_YMD: q.TI_FROM_YMD };
    const rows = Array.from({ length: 1000 }, (_, i) => lesson(school, { ...day, CLASS_NM: String(i) }));
    const key = cases[index];
    if (key === "short") return payload(service, rows.slice(0, 999), 1000);
    if (key === "limit") return payload(service, rows, 10001);
    if (key === "wrong") return payload(service, [lesson(high, day)]);
    if (key === "wrong-first") return payload(service, [lesson(high, day), ...rows.slice(1)], 1001);
    if (key === "overlap") return payload(service, q.pIndex === "1" ? rows : [
      rows[999], lesson(school, { ...day, CLASS_NM: "1001" }),
    ], 1002);
    if (q.pIndex === "1") return payload(service, rows, 1001);
    if (key === "repeat") return payload(service, [rows[0]], 1001);
    if (key === "changed") return payload(service, [rows[0], rows[1]], 1002);
    return noRows;
  });
  for (const school of schools) {
    const data = await (await load(school)).json();
    assert.equal(data.classes.length, 1);
    assert.equal(data.timetables, null);
  }
  // No retries for corrupt pages. Only partial overlap may narrow the
  // date interval, stopping at a single day without further retries.
  const byCase = key => calls.filter(c => c.query.SD_SCHUL_CODE === schools[cases.indexOf(key)].code
    && c.service !== "classInfo");
  for (const key of ["short", "limit", "wrong", "wrong-first"]) assert.equal(byCase(key).length, 1);
  for (const key of ["repeat", "changed", "missing"]) assert.equal(byCase(key).length, 2);
  assert.deepEqual(byCase("overlap").map(c => c.query.TI_TO_YMD),
    ["20270110", "20270110", "20270106", "20270106", "20270104", "20270104"]);
});

test("마지막 페이지가 정확히 1000행이면 다음 쪽 조회 없이 멈추고, 전송 오류는 10초간 재시도하지 않는다", async t => {
  const school = find("마루초등학교");
  let reachable = false;
  const calls = mock(t, (service, q) => {
    if (service === "classInfo") return noRows;
    if (!reachable) throw Error("fixture-secret");
    return payload(service, Array.from({ length: 1000 }, (_, i) =>
      lesson(school, { ALL_TI_YMD: q.TI_FROM_YMD, CLASS_NM: String(i) })));
  });
  assert.equal((await (await load(school)).json()).timetables, null);
  reachable = true;
  t.mock.timers.tick(9_999);
  assert.equal((await (await load(school)).json()).timetables, null);
  assert.equal(calls.length, 2);
  t.mock.timers.tick(1);
  const recovered = await (await load(school)).json();
  assert.equal(recovered.timetables.length, 1000);
  assert.equal(calls.length, 3);
});

function sliced(service, rows, page) {
  return payload(service, rows.slice((page - 1) * 1000, page * 1000), rows.length);
}

test("오산원일중 1,337행 중 첫 쪽 72쌍·경계 1쌍이 중복되면 두 구간으로 검산한 뒤 31개 반을 돌려준다", async t => {
  const school = find("오산원일중학교");
  // Synthetic data with the observed counts. Row 924 is an unnamed
  // subject on 2027-01-01, present in both pages of the weekly query.
  const days = ["20261228", "20261229", "20261230", "20261231", "20270101"];
  const lessons = Array.from({ length: 1264 }, (_, i) => {
    const group = Math.floor(i / 5) % 31;
    return lesson(school, {
      ALL_TI_YMD: days[i % days.length], GRADE: String(1 + Math.floor(group / 11)),
      CLASS_NM: String(1 + group % 11), PERIO: String(1 + Math.floor(i / 155)),
      ITRT_CNTNT: i === 924 ? null : "음악",
    });
  });
  const raw = [...lessons.slice(0, 928), ...lessons.slice(0, 72), lessons[924], ...lessons.slice(928)];
  const calls = mock(t, (service, q) => {
    if (service === "classInfo") return noRows;
    return sliced(service, raw.filter(r => r.ALL_TI_YMD >= q.TI_FROM_YMD && r.ALL_TI_YMD <= q.TI_TO_YMD),
      Number(q.pIndex));
  }, "2027-01-01T02:00:00Z");
  const data = await (await load(school)).json();
  assert.equal(data.timetables.length, 31);
  const periods = data.timetables.flatMap(t => t.periods);
  assert.equal(periods.length, 1264);
  assert.deepEqual(periods.filter(p => !p.subject), [{ date: "2027-01-01", period: 6, subject: null }]);
  await load(school);
  const requests = calls.filter(c => c.service === "misTimetable");
  assert.deepEqual(requests.map(({ query: q }) => [q.TI_FROM_YMD, q.TI_TO_YMD, q.pIndex]), [
    ["20261228", "20270103", "1"], ["20261228", "20270103", "2"],
    ["20261228", "20261230", "1"], ["20261231", "20270103", "1"],
  ]);
  assert.equal(new Set(requests.map(c => c.opts.signal)).size, 1);
});

test("분할한 결과의 합이 달라지거나 다른 구간의 행이 섞이면 주간 시간표를 비운다", async t => {
  const schools = [find("문시중학교"), find("세마중학교")];
  const calls = mock(t, (service, q) => {
    if (service === "classInfo") return noRows;
    const school = schools.find(s => s.code === q.SD_SCHUL_CODE);
    const weekly = q.TI_FROM_YMD === "20270104" && q.TI_TO_YMD === "20270110";
    const count = weekly ? 1002 : q.TI_TO_YMD === "20270106" ? 700 : 301;
    const rows = Array.from({ length: count }, (_, i) =>
      lesson(school, { CLASS_NM: String(i), ALL_TI_YMD: q.TI_FROM_YMD }));
    if (weekly) rows[1000] = rows[999];
    else if (school === schools[1]) rows[0].ALL_TI_YMD = "20270107";
    return sliced(service, rows, Number(q.pIndex));
  });
  for (const school of schools) assert.equal((await (await load(school)).json()).timetables, null);
  assert.equal(calls.filter(c => c.service === "misTimetable").length, 4 + 3);
});

test("재분할과 페이지 조회는 주간 전체에서 요청 열 번과 단일 제한 시간을 공유한다", async t => {
  const schools = [find("매홀중학교"), find("성호중학교")];
  const calls = mock(t, (service, q) => {
    if (service === "classInfo") return noRows;
    const school = schools.find(s => s.code === q.SD_SCHUL_CODE);
    const days = Number(q.TI_TO_YMD) - Number(q.TI_FROM_YMD) + 1;
    let count = days === 7 ? 4000 : days >= 3 ? 2000 : 1000;
    if (school === schools[1] && days <= 2 && q.TI_TO_YMD <= "20270106") count += days === 1 ? 1 : -1;
    const rows = Array.from({ length: count }, (_, i) =>
      lesson(school, { ALL_TI_YMD: q.TI_FROM_YMD, CLASS_NM: String(i) }));
    if (days >= 3) rows[1000] = rows[999];
    return sliced(service, rows, Number(q.pIndex));
  });
  const complete = await (await load(schools[0])).json();
  assert.equal(complete.timetables.flatMap(t => t.periods).length, 4000);
  const incomplete = await (await load(schools[1])).json();
  assert.equal(incomplete.timetables, null);
  const attempts = schools.map(s => calls.filter(c => c.service === "misTimetable" && c.query.SD_SCHUL_CODE === s.code));
  assert.deepEqual(attempts.map(a => a.length), [10, 9]);
  for (const group of attempts) assert.equal(new Set(group.map(c => c.opts.signal)).size, 1);
});
