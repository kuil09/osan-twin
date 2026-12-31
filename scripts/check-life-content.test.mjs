import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

registerHooks({
  resolve(id, context, next) {
    if (id === "@/components/Charts") return next(new URL("../src/components/Charts.tsx", import.meta.url).href, context);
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
  const letter = event("letter-unam-e-1353113");
  assert.match(detail(letter),/tel:031-376-1595/);
  assert.match(detail(letter),/nttSn=1353113/);
  assert.match(detail(letter),/학사일정/);
  for (const item of schools) {
    assert.match(item.url, /^https:\/\/[\w-]+\.goehs\.kr\//);
    assert.match(detail(item), /href="tel:031-/);
    assert.doesNotMatch(detail(item), /open\.neis|foodmenu/);
  }
  assert.match(detail(event("ev-016")), /tel:031-374-2304/);
  assert.match(detail(event("ev-014")), /selectSchdulMainList/);
  assert.match(detail(event("ev-014")), /nttSn=1352837/);
  assert.match(detail(event("ev-014")), /5층 강당/);
});

test("지원 대상과 내용은 한 번만 노출하고 검증된 연락처와 사업 안내를 제공한다", () => {
  const html = detail(local.programs[0]);
  assert.equal(html.split("넷째 이상").length, 2);
  assert.match(html, /지원 대상.*자녀 순서별 지원액.*이용 방법.*tel:031-8036-7485.*지원 사업 안내/s);
  assert.equal(detail(local.programs.find(p => p.id === "life-prog-006")).match(/tel:/g).length, 2);
  assert.match(detail(local.changes[0]), /경기도 고시.*175066105|175066105.*경기도 고시/s);
  assert.match(local.changes[0].positions[0].url,/0812010000/);
  assert.match(detail(local.changes[0]),/보상 시기/);
  assert.match(detail(local.roads.find(r=>r.id==="life-road-004")), /2027년 12월 완공 목표/);
  assert.doesNotMatch(detail(local.roads[0]),/관련 기사/);
  assert.doesNotMatch(detail({ ...local.programs[0], url: "javascript:void(0)" }), /javascript:/);
});

test("세교3 고시와 도면은 한 사업으로 묶고 주민 의견 마감과 용역 입찰을 구분한다", async () => {
  const { ScenarioView } = await import("../src/components/ScenarioView.tsx");
  const read = file => JSON.parse(readFileSync(new URL("../data/" + file + ".json", import.meta.url), "utf8"));
  const segyo = read("scenario_segyo3");
  const scenario = renderToStaticMarkup(React.createElement(ScenarioView, {
    segyo, flood: read("scenario_flood"), traffic: read("scenario_traffic"),
    highway: read("city_stats").highway_traffic_2025,
  }));
  const changes = local.changes.filter(c => c.title.includes("세교3"));
  assert.equal(changes.length, 1);
  const [item] = changes;
  assert.equal(item.dong, "가수동·가장동·궐동·금암동·누읍동·두곡동·벌음동·서동·탑동 일부");
  assert.ok(scenario.includes(item.dong));
  assert.equal(item.deadline, null);
  assert.equal(item.comment_how, null);
  assert.equal(item.lat, null);
  assert.equal(item.lon, null);
  for (const html of [scenario, detail(item)]) {
    assert.match(html, /seq=626159".*?지정 고시·총괄도/);
    assert.match(html, /seq=626161".*?세부 지형도면 열람/);
    assert.match(html, /tel:031-8036-7868/);
    assert.match(html, /tel:031-250-6097/);
    assert.match(html, /4,307,144㎡/);
    assert.match(html, /편입면적/);
    assert.doesNotMatch(html, /tax-park|의견 마감|마감일 저장|신청 시작 저장/);
  }
  assert.equal(segyo.boundary_status, "official_maps_only");
  assert.match(scenario, /LH 설계 공모 기준.*33,000세대.*75,900명.*최초 승인 목표는 2028년/s);
  assert.match(scenario, /2026-11-30.*입찰.*bidNum=2604296.*bidNum=2604297/s);
  assert.match(detail(local.changes.find(c => c.id === "chg-001")), /tel:031-8036-7854/);
  assert.match(detail(local.changes.find(c => c.id === "chg-003")), /tel:031-8036-7864/);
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

test("연간 지급액으로 총액을 계산하고 신고 기한과 거주 요건을 구별한다", () => {
  const birth = local.programs.find(item => item.id === "life-prog-001");
  assert.deepEqual(birth.payments.map(p => [p.child, p.annual, p.years, p.annual * p.years]), [
    ["첫째",100,1,100], ["둘째",200,1,200], ["셋째",100,3,300], ["넷째 이상",200,3,600],
  ]);
  const html = detail(birth);
  assert.match(html, /2026년 1월 1일.*6개월.*넷째 이상.*600만 원.*매년 200만 원씩 3년.*신고한 날부터 1년/s);
  assert.match(html, /www.law.go.kr/);
  assert.match(html, /www.childcare.go.kr/);
  assert.match(birth.summary,/넷째 이상 600만 원 .*200만 원씩 3년/);
});

test("기한이 지난 지원·혜택이 없는 서비스·청년 연령 기준 연도 만료는 모집에서 제외한다", async () => {
  const benefits = async day => (await loadNeighborhood(day)).programs.map(x=>x.id);
  assert.ok((await benefits("2026-12-10")).includes("life-prog-002"));
  assert.ok(!(await benefits("2026-12-11")).includes("life-prog-002"));
  assert.ok(!(await benefits("2027-01-01")).includes("life-prog-003"));
  for (const item of local.programs) {
    assert.ok(item.audience && item.benefit && item.how_to_apply);
    assert.doesNotMatch(detail(item),/확인되지|적혀 있|비워 둠|신청하지 않음|2025.12/);
    assert.ok(!["life-prog-007","life-prog-009"].includes(item.id));
  }
});

test("접수 개시일과 18시 마감 기준은 KST로 일치하고 시간 없는 마감은 날을 넘겨야 종료된다", async t => {
  const { applicationTiming } = await import("../src/lib/life-timing.ts");
  const scholarship = event("ev-003");
  const date = (stamp) => Date.parse(stamp + "+09:00");
  t.mock.timers.enable({ apis: ["Date"], now: date("2027-01-19T23:59:59") });
  assert.match(detail(scholarship), /모집 공고/);
  t.mock.timers.setTime(date("2027-01-20T00:00:00"));
  assert.match(detail(scholarship), /신청 안내/);
  let blob;
  t.mock.method(URL,"createObjectURL", data=>{ blob=data; return "blob:fixture"; });
  globalThis.document = {createElement:()=>({click(){}})};
  globalThis.window = {setTimeout(){}};
  t.after(() => { delete globalThis.document; delete globalThis.window; });
  React.Children.toArray(LifeContent({item:scholarship}).props.children).find(n=>n.type==="button").props.onClick();
  assert.match(await blob.text(),/DTSTART:20270126T090000Z/);
  t.mock.timers.setTime(date("2027-01-26T17:59:59"));
  assert.match(detail(scholarship), /18:00 마감일 저장/);
  t.mock.timers.setTime(date("2027-01-26T18:00:00"));
  assert.doesNotMatch(detail(scholarship),/마감일 저장|신청 안내/);
  assert.ok(!(await loadNeighborhood()).events.some(x=>x.id==="ev-003"));
  assert.ok(!applicationTiming(event("ev-010"),new Date(date("2027-01-29T23:59:59"))).expired);
  assert.ok(applicationTiming(event("ev-010"),new Date(date("2027-01-30T00:00:00"))).expired);
  assert.equal(applicationTiming({...scholarship,deadline_at:"2027-01-26T18:00:00"}).at,null);
  const {isDining}=await import("../src/lib/public-exposure.ts");
  assert.equal(local.businesses.filter(isDining).length,17);
  assert.match(detail(local.businesses[0]),/편의점 영업 종료를 뜻하지/);
  assert.equal(local.businesses[0].deadline_at,"2027-01-08T18:00:00+09:00");
});

test("공고 게시일과 선착순 개시 시각, 수업을 구분하고 개강 후 모집에서 내린다",async t=>{
  const {applicationTiming,eventDates,isApplication}=await import("../src/lib/life-timing.ts");
  const cls=event("ev-007");
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2027-01-04T09:59:59+09:00")});
  assert.ok(applicationTiming(cls).upcoming && isApplication(cls));
  assert.equal(eventDates(cls),"신청 시작 2027.01.04 10:00\n수업 2027.01.19 ~ 2027.02.11");
  assert.match(detail(cls),/10:00 신청 시작 저장/);
  t.mock.timers.tick(1000);
  assert.ok(!applicationTiming(cls).upcoming);
  assert.doesNotMatch(detail(cls),/신청 시작 저장/);
  assert.equal(applicationTiming({...cls,apply_at:"2027-01-03T12:01:00+09:00"}).opening,"");
  assert.match(eventDates(cls),/잔여 자리 문의/);
  assert.ok(!isApplication({...cls,title:"겨울독서문화교실 신청 취소 공지"}));
  assert.ok(!isApplication({...cls,title:"겨울독서문화교실 모집 결과"}));
  assert.ok(!isApplication({title:"연극단원 모집",published_at:"2027-01-02"}));
  assert.equal(eventDates({title:"연극단원 모집",published_at:"2027-01-02"}),"2027.01.02 게시");
  assert.ok(!isApplication(event("ev-001")));
  t.mock.timers.setTime(Date.parse("2027-01-19T00:00:00+09:00"));
  assert.ok(!isApplication(cls));
  assert.doesNotMatch(detail(cls),/신청 안내|신청 시작/);
  assert.equal(eventDates(cls),"수업 2027.01.19 ~ 2027.02.11");
  assert.ok((await loadNeighborhood()).events.some(x=>x.id===cls.id));
});
