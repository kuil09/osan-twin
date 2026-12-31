import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

registerHooks({
  resolve(id, context, next) {
    const json = id.endsWith(".json");
    const path = id.startsWith("@/") ? new URL("../src/" + id.slice(2) + (json ? "" : ".ts"), import.meta.url).href
      : id === "./place-format" ? "./place-format.ts" : id;
    return json ? { ...next(path, context), importAttributes: { type: "json" } } : next(path, context);
  },
  load(url, context, next) {
    if (!url.endsWith(".tsx")) return next(url, context);
    const { outputText } = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      fileName: url, compilerOptions: { jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
    });
    return { format: "module", source: outputText, shortCircuit: true };
  },
});

const { loadNeighborhood } = await import("../src/lib/local-data.ts");
const { LifeContent } = await import("../src/components/LifeContent.tsx");
const local = await loadNeighborhood("2026-12-31");
const detail = item => renderToStaticMarkup(React.createElement(LifeContent, { item }));
const event = id => local.events.find(e => e.id === id);

test("학사일정은 학교 홈페이지와 교무실 또는 대표 번호로 연결한다", () => {
  const schools = local.events.filter(e => e.category.includes("학사일정"));
  assert.equal(schools.length, 10);
  for (const item of schools) {
    assert.match(item.url, /^https:\/\/[\w-]+\.goehs\.kr\//);
    assert.match(detail(item), /href="tel:031-/);
    assert.doesNotMatch(detail(item), /open\.neis|foodmenu/);
  }
  assert.match(detail(event("ev-016")), /tel:031-374-2304/);
  assert.match(detail(event("ev-014")), /selectSchdulMainList/);
});

test("지원 대상과 내용은 한 번만 노출하고 검증된 연락처와 사업 안내를 제공한다", () => {
  const html = detail(local.programs[0]);
  assert.equal(html.split("출산장려금 첫째").length, 2);
  assert.match(html, /지원 대상.*지원 내용.*이용 방법.*tel:031-8036-7485.*지원 사업 안내/s);
  assert.equal(detail(local.programs[5]).match(/tel:/g).length, 2);
  assert.match(detail(local.changes[0]), /0812010000/);
  assert.doesNotMatch(detail({ ...local.programs[0], url: "javascript:void(0)" }), /javascript:/);
});

test("콘서트 예매 마감과 공연은 다른 날짜와 UID로 저장하고 종료 후 마감 버튼을 숨긴다", async t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-28T20:15:00+09:00") });
  const concert = event("ev-010");
  assert.match(detail(concert), /1월 29일 예매 마감 저장.*1월 30일 공연 일정 저장/s);
  const files = [];
  t.mock.method(URL, "createObjectURL", blob => { files.push(blob.text()); return "blob:fixture"; });
  globalThis.document = { createElement: () => ({ click() {} }) };
  globalThis.window = { setTimeout() {} };
  t.after(() => { delete globalThis.document; delete globalThis.window; });
  const save = item => React.Children.toArray(LifeContent({ item }).props.children)
    .filter(child => child.type === "button").forEach(button => button.props.onClick());
  save(concert);
  const [deadline, show] = await Promise.all(files);
  assert.match(deadline, /UID:ev-010-deadline-.*\r\n[\s\S]*DTSTART;VALUE=DATE:20270129\r\nDTEND;VALUE=DATE:20270130/);
  assert.match(show, /UID:ev-010-schedule-.*\r\n[\s\S]*DTSTART;VALUE=DATE:20270130\r\nDTEND;VALUE=DATE:20270131/);
  t.mock.timers.setTime(Date.parse("2027-01-30T00:00:00+09:00"));
  assert.doesNotMatch(detail(concert), /예매 마감 저장|예매 안내/);
  assert.match(detail(concert), /공연 일정 저장/);
});
