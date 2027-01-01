// node --experimental-strip-types --test scripts/check-school-calendar.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(id, context, next) {
    if (id.startsWith("@/lib/")) return next(new URL("../src/" + id.slice(2) + ".ts", import.meta.url).href, context);
    if (id.endsWith(".json")) return { ...next(id, context), importAttributes: { type: "json" } };
    return next(id, context);
  },
});

const { GET } = await import("../src/app/api/school-calendar/route.ts");
const { neisSchedule } = await import("../src/lib/school-calendar.ts");
const { mealSchools } = await import("../src/lib/school-meals.ts");

const from = "2027-01-01", to = "2027-03-02";
const school = mealSchools[0];
const row = (title = "졸업식", day = "20270104", extra = {}, selected = school) => ({
  ATPT_OFCDC_SC_CODE: "J10", SD_SCHUL_CODE: selected.code, SCHUL_NM: selected.name,
  AA_YMD: day, EVENT_NM: title, DGHT_CRSE_SC_NM: "주간", SCHUL_CRSE_SC_NM: "초등학교", ...extra,
});
const payload = (...rows) => ({
  SchoolSchedule: [{ head: [{ list_total_count: rows.length }, { RESULT: { CODE: "INFO-000" } }] }, { row: rows }],
});
const parse = data => neisSchedule(data, school, from, to);
const request = query => GET(new Request("https://site.invalid/api/school-calendar?" + query));
const bySchool = selected => request("school=" + selected.code);
const fakeKey = "test-only-neis-value";

function mock(t, fetcher, now = "2027-01-01T10:00:00+09:00") {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse(now) });
  const env = process.env;
  process.env = { NEIS_API_KEY: fakeKey };
  t.after(() => { process.env = env; });
  return t.mock.method(globalThis, "fetch", fetcher);
}

test("학사일정은 오산 학교 48곳 각각의 코드·학교명·교육청을 함께 대조한다", () => {
  assert.equal(mealSchools.length, 48);
  for (const selected of mealSchools) {
    const data = payload(row("입학식", "20270302", {}, selected));
    assert.equal(neisSchedule(data, selected, from, to)[0].start, to);
    if (school !== selected) assert.throws(() => parse(data));
  }
  assert.throws(() => parse(payload(row(), row("입학식", "20270302", { ATPT_OFCDC_SC_CODE: "B10" }))));
  assert.throws(() => parse(payload(row("입학식", "20270302", { SCHUL_NM: "다른 학교" }))));
});

test("중고등학교의 해당 없는 학년 표시는 일정 오류나 행사 대상이 되지 않는다", () => {
  const events = parse(payload(row("졸업식", "20270104", {
    ONE_GRADE_EVENT_YN: "N", TW_GRADE_EVENT_YN: "N", THREE_GRADE_EVENT_YN: "Y",
    FR_GRADE_EVENT_YN: "*", FIV_GRADE_EVENT_YN: "*", SIX_GRADE_EVENT_YN: "*",
  })));
  assert.deepEqual(events.map(event => event.grades), [[3]]);
});

test("방학은 실제 연속일만 묶고 빠진 주말·학년 변경·다른 과정·주야간은 분리한다", () => {
  const winter = (day, extra = {}) => row(" 겨울 방학 ", "202701" + day, { ONE_GRADE_EVENT_YN: "Y", ...extra });
  const rows = parse(payload(
    winter("05"), winter("01"), winter("04"), winter("04"), row("겨울방학", "20270105", { TW_GRADE_EVENT_YN: "Y" }),
    row("토요휴업일", "20270102"), row("일요일", "20270103"), row("휴업일", "20270103"), row("주말", "20270110"),
    winter("04", { TW_GRADE_EVENT_YN: "Y" }), winter("06"), winter("06", { SCHUL_CRSE_SC_NM: "중학교" }),
    winter("06", { DGHT_CRSE_SC_NM: "야간" }), row("토요과학 교실", "20270102"), row("신정", "20270101"),
  ));
  assert.deepEqual(rows.map(r => [r.start.slice(-2), r.end.slice(-2), r.title, r.grades]), [
    ["01", "01", "겨울 방학", [1]], ["01", "01", "신정", []], ["02", "02", "토요과학 교실", []],
    ["04", "05", "겨울 방학", [1, 2]], ["06", "06", "겨울 방학", [1]],
    ["06", "06", "겨울 방학", [1]], ["06", "06", "겨울 방학", [1]],
  ]);
  assert.deepEqual(parse(payload(row("휴업일"), row("신입생 학부모 설명회"))).map(event => event.title),
    ["휴업일", "신입생 학부모 설명회"]);
  assert.equal(rows[5].course, "중학교");
  assert.equal(rows[6].shift, "야간");
  assert.deepEqual(parse(payload(row("개학식", "20270302", {
    SIX_GRADE_EVENT_YN: "Y", THREE_GRADE_EVENT_YN: "Y", FR_GRADE_EVENT_YN: "Y", FIV_GRADE_EVENT_YN: "Y",
  })))[0].grades, [3, 4, 5, 6]);
});

test("취소·민감 제목과 비공개 내용은 내보내지 않고 허용된 공개 필드만 반환한다", () => {
  const blocked = [
    "학생 명 단", "학예회 연기", "현장체험학습 취\u200b소", "개인 정보", "홍○동", "김**", "김OO", "김ㅇㅇ",
    "합격자 발표", "가족 연락처", "전화 ０１０-１２３４-５６７８", "a@invalid", "https://invalid",
    "비공개", "행사 <br>", "배정 결과", "공개...", "학생: 가상인", "가상인 학생 상담", "0123456789",
  ];
  const rows = parse(payload(
    ...blocked.map(title => row(title)),
    row("체육대회", "20270105", { EVENT_CNTNT: "우천으로 취 소" }),
    row("졸업식", "20270106", {
      SCHUL_CRSE_SC_NM: "공개하지 않을 부가 정보", DGHT_CRSE_SC_NM: "외부 값",
      EVENT_CNTNT: "내부 행사 세부 내용", LOAD_DTM: "internal",
    }),
  ));
  assert.deepEqual(rows, [{
    start: "2027-01-06", end: "2027-01-06", title: "졸업식", grades: [], course: null, shift: null,
  }]);
});

test("빈 응답과 잘못된 코드·형식·누락·범위 이탈을 구분한다", () => {
  assert.deepEqual(parse({ RESULT: { CODE: "INFO-200" } }), []);
  assert.deepEqual(parse(payload()), []);
  const incomplete = payload(row());
  incomplete.SchoolSchedule[0].head[0].list_total_count = 2;
  const partial = payload(row());
  partial.SchoolSchedule[0].head[1].RESULT.CODE = "ERROR-290";
  for (const invalid of [
    null, {}, incomplete, partial, { RESULT: { CODE: "ERROR-290" } }, { ...payload(row()), RESULT: { CODE: "INFO-200" } },
    payload(...Array(1001).fill(row())), payload(row("졸업식", "20270229")), payload(row("졸업식", "2027011")),
    payload(row("졸업식", 20270101)), payload(row("졸업식", "20261231")), payload(row("학교", "20270303")),
    payload(row(123)), payload(row("졸업식", "20270103", { ONE_GRADE_EVENT_YN: "invalid" })),
  ]) assert.throws(() => parse(invalid));
});

test("학교 단일 매개변수만 허용하고 미설정·샘플 키로 요청하지 않는다", async t => {
  const calls = mock(t, () => { throw Error("unexpected request"); });
  const query = "school=" + school.code;
  for (const invalid of ["", "school=", "school=0000000", query + "&" + query, query + "&date=" + from,
    query + "&lat=37", query + "&schoolName=unknown", query + "&KEY=other"]) {
    const result = await request(invalid);
    assert.equal(result.status, 400);
    assert.equal(result.headers.get("cache-control"), "no-store");
  }
  for (const key of ["", "    ", "sample", "Sample Key", "SAMPLE_KEY"]) {
    process.env.NEIS_API_KEY = key;
    const result = await bySchool(school);
    assert.deepEqual(await result.json(), { source: "school-link", from, to, items: null });
  }
  assert.equal(calls.mock.callCount(), 0);
});

test("나이스 공식 API만 호출하고 동시 조회와 2시간 서버 캐시를 공유한다", async t => {
  const calls = mock(t, async (url, options) => {
    assert.equal(url.origin + url.pathname, "https://open.neis.go.kr/hub/SchoolSchedule");
    assert.deepEqual(Object.fromEntries(url.searchParams), {
      KEY: fakeKey, Type: "json", pIndex: "1", pSize: "1000", ATPT_OFCDC_SC_CODE: "J10",
      SD_SCHUL_CODE: school.code, AA_FROM_YMD: "20270101", AA_TO_YMD: "20270302",
    });
    assert.equal(options.redirect, "error");
    assert.equal(options.cache, "no-store");
    assert.ok(options.signal instanceof AbortSignal);
    return Response.json(payload(row()));
  });
  const [a, b] = await Promise.all([bySchool(school), bySchool(school)]);
  assert.equal(a.status, 200);
  assert.match(a.headers.get("cache-control"), /s-maxage=1800,/);
  const first = await a.json();
  assert.equal(first.source, "neis");
  assert.equal(first.items[0].title, "졸업식");
  assert.deepEqual(first, await b.json());
  assert.doesNotMatch(JSON.stringify(first), new RegExp(fakeKey));
  t.mock.timers.tick(7_199_000);
  assert.match((await bySchool(school)).headers.get("cache-control"), /s-maxage=1,/);
  assert.equal(calls.mock.callCount(), 1);
  t.mock.timers.tick(1000);
  assert.equal((await bySchool(school)).status, 200);
  assert.equal(calls.mock.callCount(), 2);
});

test("한국 자정에 조회 구간과 서버 캐시를 바꾸고 CDN 유효기간도 넘기지 않는다", async t => {
  const calls = mock(t, async () => Response.json({ RESULT: { CODE: "INFO-200" } }), "2027-01-01T14:59:58.000Z");
  const late = await bySchool(mealSchools[1]);
  assert.match(late.headers.get("cache-control"), /s-maxage=2,/);
  assert.deepEqual(await late.json(), { source: "neis", from, to, items: [] });
  t.mock.timers.tick(2000);
  assert.deepEqual(await (await bySchool(mealSchools[1])).json(), {
    source: "neis", from: "2027-01-02", to: "2027-03-03", items: [],
  });
  assert.equal(calls.mock.callCount(), 2);
});

test("권한 오류·요청 실패·불완전한 학사일정은 503으로 처리하고 URL·키를 노출하지 않는다", async t => {
  const calls = mock(t, async url => {
    const code = url.searchParams.get("SD_SCHUL_CODE");
    if (code === mealSchools[2].code) return Response.json({ RESULT: { CODE: "ERROR-290" } });
    if (code === mealSchools[3].code) return new Response("", { status: 403 });
    if (code === mealSchools[4].code) return Response.json(payload(row()));
    throw Error("upstream failure " + url);
  });
  for (const selected of mealSchools.slice(2, 6)) {
    const response = await bySchool(selected);
    assert.equal(response.status, 503);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.doesNotMatch(await response.text(), /test-only-neis-value|ERROR-290|KEY=|go\.kr/);
    t.mock.timers.tick(15*60_000); // Each case starts after the provider-level hold.
  }
  assert.equal(calls.mock.callCount(), 4);
});
