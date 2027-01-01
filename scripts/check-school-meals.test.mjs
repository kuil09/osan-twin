// node --experimental-strip-types --test scripts/check-school-meals.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { civicPlaces } from "../src/lib/map/civic-places.ts";
import links from "../src/lib/map/civic-links.json" with { type: "json" };
import {
  dayMenus, mealSchools, neisMenus, plusDays, schoolsAt,
} from "../src/lib/school-meals.ts";

registerHooks({
  resolve(id, context, next) {
    if (id.startsWith("@/lib/")) return next(new URL("../src/" + id.slice(2) + ".ts", import.meta.url).href, context);
    if (id.endsWith(".json")) return { ...next(id, context), importAttributes: { type: "json" } };
    return next(id, context);
  },
});
const { GET } = await import("../src/app/api/school-meals/route.ts");
const { seoulDay } = await import("../src/lib/service-day.ts");
const [school] = schoolsAt("가수초등학교");
const week = "2026-12-27";

test("오산 지도에 있는 초중고·특수학교의 NEIS 코드와 공식 식단 주소가 일대일로 대응한다", () => {
  const names = civicPlaces.filter(([k]) => k === "school")
    .flatMap(([, name]) => name.split(" · ")).filter(name => !name.endsWith("대학교"));
  assert.deepEqual(mealSchools.map(s => s.name).sort(), names.sort());
  assert.equal(new Set(mealSchools.map(s => s.code)).size, 48);
  for (const s of mealSchools) {
    assert.match(s.code, /^\d{7}$/);
    const link = links.find(l => l.name === s.name);
    assert.equal(new URL(s.url).origin, new URL(link.url).origin);
    if (link.menu?.includes("/foodmenu/")) assert.equal(s.url, link.menu);
  }
  assert.deepEqual(schoolsAt("오산고등학교 · 오산중학교").map(s => s.code), ["7530198", "7679132"]);
  assert.deepEqual(schoolsAt("오산대학교"), []);
  assert.deepEqual(schoolsAt("가수초"), []);
});

function payload(s, date, changes = {}) {
  return { mealServiceDietInfo: [
    { head: [{ list_total_count: 1 }, { RESULT: { CODE: "INFO-000" } }] },
    { row: [{ ATPT_OFCDC_SC_CODE: "J10", SD_SCHUL_CODE: s.code, SCHUL_NM: s.name,
      MMEAL_SC_NM: "중식", MLSV_YMD: date.replaceAll("-", ""), DDISH_NM: "차수수밥<br/>육개장 (1.5.6.16)", ...changes }] },
  ] };
}

test("나이스 무자료와 오류·다른 학교·누락된 행을 구분한다", () => {
  const read = data => neisMenus(data, school, week, "2027-01-09");
  assert.deepEqual(read({ RESULT: { CODE: "INFO-200" } }), []);
  assert.throws(() => read({ RESULT: { CODE: "ERROR-300" } }));
  assert.throws(() => read(payload(mealSchools[1], week)));
  assert.throws(() => read(payload(school, "2026-12-26")));
  assert.throws(() => read(payload(school, week, { ATPT_OFCDC_SC_CODE: "B10" })));
  const data = payload(school, week);
  assert.deepEqual(read(data)[0].dishes, ["차수수밥", "육개장 (1.5.6.16)"]);
  data.mealServiceDietInfo[0].head[0].list_total_count = 6;
  assert.throws(() => read(data));
});

const request = (code, date) => GET(new Request(`https://example.com/api/school-meals?school=${code}&date=${date}`));

test("연말과 방학 공백을 지나 등록된 다음 날짜만 보여준다", () => {
  const rows = [
    ["2026-12-31", "이전 급식"], ["2027-01-01", "겨울방학"], ["2027-01-05", "된장국"], ["2027-01-04", "시래기국"],
  ].flatMap(([date, name]) => neisMenus(payload(school, date, { DDISH_NM: name }), school, week, "2027-01-09"));
  const menu = dayMenus(rows, "2027-01-01", "2027-01-09");
  assert.deepEqual(menu.today, []);
  assert.deepEqual(menu.next, [{ date: "2027-01-04", kind: "중식", dishes: ["시래기국"] }]);
});

function apiKey(t, key) {
  const saved = process.env.NEIS_API_KEY;
  if (key) process.env.NEIS_API_KEY = key;
  else delete process.env.NEIS_API_KEY;
  t.after(() => {
    if (saved === undefined) delete process.env.NEIS_API_KEY;
    else process.env.NEIS_API_KEY = saved;
  });
}

test("인증키가 없거나 샘플이면 외부 요청 없이 학교 공식 링크만 제공한다", async t => {
  apiKey(t);
  const today = seoulDay(new Date()).date;
  const calls = t.mock.method(globalThis, "fetch", () => { throw Error("unexpected request"); });
  assert.equal((await request("0000000", today)).status, 400);
  assert.equal((await request(school.code, plusDays(today, 14))).status, 400);
  assert.equal((await request(school.code, "2027-02-30")).status, 400);
  for(const extra of ["&name=home","&lat=37","&school="+school.code,"&date="+today]){
    const req=new Request("https://site.local/api/school-meals?school="+school.code+"&date="+today+extra);
    assert.equal((await GET(req)).status, 400);
  }
  const link = { source: "school-link", date: today };
  assert.deepEqual(await (await request(school.code, today)).json(), link);
  process.env.NEIS_API_KEY = "sample";
  assert.deepEqual(await (await request(school.code, today)).json(), link);
  assert.equal(calls.mock.callCount(), 0);
});

test("서버 키로 나이스만 조회하고 선택일·동시 요청을 묶어 재사용한다", async t => {
  apiKey(t, "local-unit-test");
  const today = seoulDay(new Date()).date;
  const selected = plusDays(today, 13);
  const calls = t.mock.method(globalThis, "fetch", async url => {
    assert.equal(url.hostname, "open.neis.go.kr");
    assert.equal(url.pathname, "/hub/mealServiceDietInfo");
    assert.equal(url.searchParams.get("SD_SCHUL_CODE"), school.code);
    assert.equal(url.searchParams.get("KEY"), "local-unit-test");
    assert.equal(url.searchParams.get("MLSV_FROM_YMD"), today.replaceAll("-", ""));
    assert.equal(url.searchParams.get("MLSV_TO_YMD"), plusDays(today, 26).replaceAll("-", ""));
    return Response.json(payload(school, selected));
  });
  const [a,b] = await Promise.all([request(school.code, today), request(school.code, selected)]);
  const first = await a.json();
  assert.equal(first.source, "neis");
  assert.deepEqual(first.today, []);
  assert.equal(first.next[0].date, selected);
  assert.deepEqual((await b.json()).today, first.next);
  assert.doesNotMatch(JSON.stringify(first), /local-unit-test/);
  await request(school.code, today);
  assert.equal(calls.mock.callCount(), 1);
});

test("인증 오류를 휴식일이나 등록된 식단 없음으로 응답하지 않는다", async t => {
  apiKey(t, "local-unit-test");
  const calls = t.mock.method(globalThis, "fetch", async () => Response.json({ RESULT: { CODE: "ERROR-290" } }));
  const response = await request(mealSchools[1].code, seoulDay(new Date()).date);
  assert.equal(response.status, 503);
  assert.equal(calls.mock.callCount(), 1);
  assert.doesNotMatch(await response.text(), /local-unit-test|ERROR-290/);
});

test("열량과 영양소·원산지만 식단에 붙이고 연락처와 손상된 표기는 보내지 않는다",()=>{
  const data=payload(school,week,{
    CAL_INFO:"704.7 Kcal", NTR_INFO:"탄수화물(g) : 123.0<br/>단백질(g) : 24.9<br/>전화 : 010-2222-9999",
    ORPLC_INFO:"쇠고기(종류) : 국내산(한우)<br>밥 : 국내산<br>부재료 : -<br>링크 : https://example.org",
  });
  const [meal]=neisMenus(data,school,week,week);
  assert.equal(meal.kcal,704.7);
  assert.deepEqual(meal.nutrients,[{label:"탄수화물(g)",value:"123.0"},{label:"단백질(g)",value:"24.9"}]);
  assert.deepEqual(meal.origins,[{label:"쇠고기(종류)",value:"국내산(한우)"},{label:"밥",value:"국내산"}]);
  assert.throws(()=>neisMenus({...data,RESULT:{CODE:"INFO-200"}},school,week,week));
});
