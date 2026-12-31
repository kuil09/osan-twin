// node --test scripts/check-service-day.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import ts from "typescript";

// The app imports extensionless TS modules and JSON. Resolve the same relative
// dependencies in memory so these tests need no Next server or build output.
const modules = new Map();
function load(path, base = import.meta.url) {
  const url = new URL(path.endsWith(".json") ? path : path + ".ts", base);
  if (modules.has(url.href)) return modules.get(url.href);
  const source = readFileSync(url, "utf8");
  if (url.pathname.endsWith(".json")) return JSON.parse(source);
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports = {};
  modules.set(url.href, exports);
  compileFunction(outputText, ["exports", "require"], { filename: url.pathname })(exports, name => load(name, url));
  return exports;
}

const { seoulDay } = load("../src/lib/service-day");
const { hourText, activity, medicalHours, openState, libraryHours } = load("../src/lib/live/hours");
const { libraryDay, isCityLibrary } = load("../src/lib/map/libraries");
const { siteActivity, siteStatus, siteSchedule, nextClosure } = load("../src/lib/map/site-status");
const { sites } = load("../src/lib/map/sites");
const kst = (date, time = "12:00") => new Date(`${date}T${time}:00+09:00`);
test("7개 도서관은 같은 월요일에도 관별로 문을 여는 날이 다르다", () => {
  for (const name of ["중앙","꿈두레","초평","햇살마루","소리울","청학","양산"]) {
    const branch = "오산시 " + name + "도서관";
    const early = ["중앙","꿈두레","초평","햇살마루"].includes(name);
    const regular = name === "햇살마루" ? "0900-2000" : "0900-2200";
    for (const [date, expected] of [
      ["2026-12-31","0900-1800"], ["2027-01-01",null], ["2027-01-03","0900-1800"],
      ["2027-01-04", early ? null : regular], ["2027-01-11", early ? regular : null],
      ["2027-02-06",null], ["2027-02-09",undefined],
    ]) {
      const at = kst(date);
      assert.equal(libraryDay(branch, at), expected, branch+" "+date);
      assert.equal(openState(libraryHours(null,at,branch),at).open, expected === undefined ? null : Boolean(expected));
    }
  }
  assert.equal(isCityLibrary("학교 중앙도서관"),false);
});
function site(id) {
  const match = sites.find(row => row.id === id);
  assert.ok(match, id);
  return match;
}

test("한국 자정에 목요일 평일에서 금요일 신정으로 전환한다", () => {
  const before = seoulDay(new Date("2026-12-31T14:59:59.999Z"));
  assert.deepEqual([before.date, before.day, before.minute, before.train], ["2026-12-31", "4", 1439, "weekday"]);
  const today = seoulDay(new Date("2026-12-31T15:00:00Z"));
  assert.deepEqual([today.date, today.weekday, today.name, today.minute], ["2027-01-01", 5, "금", 0]);
  assert.deepEqual([today.holiday, today.day, today.train], ["신정", "holiday", "holiday"]);
});

test("실제 요일과 영업일 키, 전철 운행 유형을 구분한다", () => {
  for (const [date, name, day, holiday, train] of [
    ["2027-01-02", "토", "6", "", "saturday"],
    ["2027-01-03", "일", "7", "", "holiday"],
    ["2027-01-04", "월", "1", "", "weekday"],
    ["2027-02-06", "토", "holiday", "설날 전날", "holiday"],
    ["2027-02-09", "화", "holiday", "설날 대체공휴일", "holiday"],
  ]) {
    const d = seoulDay(kst(date));
    assert.deepEqual([d.name, d.day, d.holiday, d.train], [name, day, holiday, train], date);
  }
});

test("자정을 넘긴 전날 영업은 공휴일에도 종료 시각 직전까지 유지한다", () => {
  const hours = { 4: "1800-0200", holiday: null };
  assert.equal(hourText(hours[4]), "18:00–다음 날 02:00");
  const last = openState(hours, kst("2027-01-01", "01:30"));
  assert.deepEqual([last.open, last.closingSoon, last.closesAt], [true, true, "02:00"]);
  assert.equal(openState(hours, kst("2027-01-01", "02:00")).phase, "off");
  assert.equal(openState({ 4: "0800-2400" }, kst("2027-01-01", "00:00")).phase, "unknown");
});

test("의료기관의 미입력 공휴일 당직은 휴진이나 평일 진료로 간주하지 않는다", () => {
  for (const type of ["clinics", "pharmacies"]) {
    const { items } = load(`../data/${type}.json`);
    const record = items.find(({ hours }) => hours.holiday === null && hours[5]);
    assert.ok(record, type);
    const hours = medicalHours(record.hours);
    assert.equal(hours[5], record.hours[5]);
    const state = openState(hours, kst("2027-01-01"));
    assert.equal(state.open, null);
    assert.deepEqual(activity(state, type), { tone: "unknown", text: "" });
  }
});

test("엔마트 원동점은 23시 종료, 은계점은 평일 24시간이고 주말에는 08시 개점", () => {
  const won = site("nmart-wondong");
  const eun = site("nmart-eungye");
  const friday = kst("2027-01-08", "23:00");
  assert.equal(siteStatus(won, friday), "오늘 영업 종료");
  assert.equal(siteStatus(eun, friday), "24시간 영업");
  assert.equal(siteStatus(eun, kst("2027-01-09", "00:00")), "08:00 영업 시작");
  assert.equal(siteStatus(eun, kst("2027-01-10", "08:00")), "영업 24:00까지");
  assert.equal(siteActivity(eun, kst("2027-01-10", "23:30")).tone, "soon");
  assert.equal(siteActivity(eun, kst("2027-01-01")).tone, "unknown");
});

test("연중무휴와 24시간 운영은 별개다", () => {
  const holiday = kst("2027-02-09", "06:59");
  assert.equal(siteStatus(site("world-food-mart-osan"), holiday), "07:00 영업 시작");
  assert.equal(siteStatus(site("nmart-osan"), holiday), "24시간 영업");
  assert.equal(nextClosure(site("nmart-osan"), holiday), null);
});

test("월별 공지가 정기휴무 규칙을 대체하고 휴점일은 특별 시간보다 우선한다", () => {
  const mart = site("emart-osan");
  assert.deepEqual(nextClosure(mart, kst("2026-12-31")), { date: "2027-01-13", confirmed: true });
  assert.equal(siteStatus(mart, kst("2027-01-13")), "오늘 휴점");
  const shifted = {
    ...mart, closureCalendar: { "2027-01": [14] },
    hoursByDate: { "2027-01-14": "1000-1600", "2027-01-15": "1000-1700" },
  };
  assert.equal(siteSchedule(shifted, kst("2027-01-13")).closed, false);
  assert.equal(siteSchedule(shifted, kst("2027-01-14")).closed, true);
  assert.equal(siteSchedule(shifted, kst("2027-01-15")).hours, "1000-1700");
  const unscheduled = { ...mart, closureCalendar: undefined };
  assert.deepEqual(nextClosure(unscheduled, kst("2027-01-01")), { date: "2027-01-13", confirmed: false });
  assert.equal(siteStatus(unscheduled, kst("2027-01-13")), "오늘 정기휴무 예정");
});

test("네스트동물의료센터의 휴게 시작·재개·마감 경계를 분 단위로 적용한다", () => {
  const vet = site("vet-nest");
  for (const [time, tone, text] of [
    ["12:29", "open", "진료 13:00까지"],
    ["12:30", "soon", "진료 13:00까지"],
    ["13:00", "later", "휴게 중 · 14:00 재개"],
    ["14:00", "open", "진료 22:00까지"],
    ["22:00", "closed", "오늘 진료 종료"],
  ]) assert.deepEqual(siteActivity(vet, kst("2027-01-04", time)), { tone, text }, time);
});

test("동물병원 명절 휴진과 대체공휴일 진료를 구분한다", () => {
  const vet = site("vet-miso");
  for (const date of ["2027-01-01", "2027-02-06", "2027-02-07", "2027-02-08"]) {
    assert.equal(siteStatus(vet, kst(date)), "오늘 휴진", date);
  }
  assert.equal(siteStatus(vet, kst("2027-02-09")), "진료 17:00까지");
  assert.equal(siteStatus(site("vet-meongnyang"), kst("2027-01-03")), "오늘 휴진");
});
