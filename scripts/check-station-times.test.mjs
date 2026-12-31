import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(id, context, next) {
    const json = id.endsWith(".json");
    const path = id.startsWith("@/") ? new URL("../src/" + id.slice(2) + (json ? "" : ".ts"), import.meta.url).href : id;
    return json ? { ...next(path, context), importAttributes: { type: "json" } } : next(path, context);
  },
});
const { stationSchedule } = await import("../src/lib/station-times.ts");
const at = (date, choice = null, rail = false, up = true) =>
  stationSchedule(Date.parse(date + ":00+09:00"), rail, up, choice);

test("신정 첫 새벽에 전날 병점행과 해당 운행일의 다음날 막차를 분리한다", () => {
  const before = at("2026-12-31T23:21");
  assert.deepEqual([before.featured.time, before.featured.destination], ["23:45", "병점"]);
  const midnight = at("2027-01-01T00:00");
  assert.deepEqual(midnight.spillover.map(r => r.time), ["00:02", "00:20"]);
  const after = at("2027-01-01T00:05");
  assert.equal(after.display.holiday, "신정");
  assert.equal(after.next.time, "00:20");
  assert.equal(after.spillover.length, 1);
  assert.equal(after.rows.at(-1).time, "00:10");
  assert.equal(after.rows.includes(after.next), false);
  assert.equal(at("2027-01-01T00:21").next.time, "05:41");
});

test("공휴일에서 평일로 넘어갈 때 전날 00:10까지만 병점행을 추천한다", () => {
  const now = at("2027-03-02T00:05");
  assert.equal(now.day, "weekday");
  assert.equal(now.next.time, "00:10");
  assert.equal(at("2027-03-02T00:11").next.time, "05:41");
  assert.equal(at("2027-03-02T00:05", null, false, false).next.time, "05:10");
});

test("내일 준비와 직접 선택, 일반열차에서 남은 당일 열차를 끼워 넣지 않는다", () => {
  const date = "2026-12-31";
  const choice = { date, day: "tomorrow" };
  const now = date + "T20:00";
  const selected = at(now, choice);
  assert.deepEqual([selected.display.date, selected.day, selected.featured.time], ["2027-01-01", "holiday", "05:41"]);
  assert.equal(at(now, choice, false, false).featured.time, "05:10");
  assert.equal(at(now, choice, true).featured.time, "07:27");
  assert.equal(at(now, { date, day: "saturday" }).label, "첫차");
  assert.equal(at("2027-01-01T00:05", choice).automatic, true);
  assert.equal(at("2027-01-01T00:05", null, true).spillover.length, 0);
});
