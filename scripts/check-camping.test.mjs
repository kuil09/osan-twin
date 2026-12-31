// node --test scripts/check-camping.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import ts from "typescript";

function load(path, from = import.meta.url) {
  const json = path.endsWith(".json");
  const url = new URL(json ? path : path + ".ts", from);
  const source = readFileSync(url, "utf8");
  if (json) return JSON.parse(source);
  const { outputText } = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require"], { filename: url.pathname })(exports, name => load(name, url));
  return exports;
}
const { campingNight } = load("../src/lib/map/camping");
const prices = date => campingNight(date).rates.map(r => r.price);

test("일요일은 평일 요금이고 금·토요일과 공휴일 및 그 전날은 주말 요금이다", () => {
  for (const date of ["2027-01-03", "2027-01-07"]) {
    assert.deepEqual(prices(date), [20000, 80000, 100000], date);
  }
  for (const date of ["2026-12-31", "2027-01-01", "2027-01-08", "2027-01-09", "2027-02-28", "2027-05-03"]) {
    assert.deepEqual(prices(date), [25000, 100000, 110000], date);
  }
  assert.equal(campingNight("2027-01-03").weekday, "일");
  assert.equal(campingNight("2027-01-01").label, "신정");
});

test("7~8월에는 요일과 공휴일보다 성수기 요금이 우선한다", () => {
  assert.deepEqual(prices("2027-06-30"), [20000, 80000, 100000]);
  for (const date of ["2027-07-01", "2027-08-15", "2027-08-31"]) {
    assert.deepEqual(prices(date), [25000, 120000, 180000], date);
  }
  assert.deepEqual(prices("2027-09-01"), [20000, 80000, 100000]);
});

test("시민 할인은 각 시설 기본료의 30%이며 잘못된 날짜에는 요금을 표시하지 않는다", () => {
  assert.deepEqual(campingNight("2027-01-10").rates.map(r => r.resident), [14000, 56000, 70000]);
  assert.deepEqual(campingNight("2027-01-09").rates.map(r => r.resident), [17500, 70000, 77000]);
  assert.deepEqual(campingNight("2027-07-10").rates.map(r => r.resident), [17500, 84000, 126000]);
  for (const date of ["", "2027-02-29", "2027-13-01"]) assert.equal(campingNight(date), null);
});
