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
  assert.match(detail(local.roads.find(r=>r.id==="life-road-004")), /2027년 6월 완공 목표/);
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
  assert.match(detail(concert), /1월 29일 예매 마감 저장.*1월 30일 17:00 공연 일정 저장/s);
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
  assert.match(show, /UID:ev-010-schedule-.*\r\n[\s\S]*DTSTART:20270130T080000Z\r\nDTEND:20270130T100000Z/);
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
  assert.match(detail(cls),/선착순/);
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
  assert.doesNotMatch(detail(cls),/신청 안내|신청 시작|선착순/);
  assert.match(detail(cls),/세 강좌가 각각 네 번/);
  assert.equal(eventDates(cls),"수업 2027.01.19 ~ 2027.02.11");
  assert.ok((await loadNeighborhood()).events.some(x=>x.id===cls.id));
});

test("공연 회차는 선택한 날짜만 저장하며 시작한 공연을 다시 예약하도록 유도하지 않는다", async t=>{
  const {eventSessions}=await import("../src/lib/life-timing.ts");
  const {calendarFile}=await import("../src/lib/schedule-file.ts");
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2027-01-17T10:40:00+09:00")});
  const musical={...event("ev-009"),session_day:"2027-01-17"};
  const html=detail(musical);
  assert.match(html,/1월 17일 11:00 공연 일정 저장.*1월 17일 14:00 공연 일정 저장/);
  assert.doesNotMatch(html,/1월 16일|010-\d/);
  assert.match(html,/한 회에 70분/);
  const slots=eventSessions(musical);
  assert.deepEqual(slots.map(s=>s.time),["11:00","14:00"]);
  const files=slots.map(slot=>calendarFile(musical,slot.day,"schedule",slot));
  assert.notEqual(files[0].filename,files[1].filename);
  assert.notEqual(files[0].content.match(/UID:.*/)[0],files[1].content.match(/UID:.*/)[0]);
  assert.match(files[0].content,/DTSTART:20270117T020000Z\r\nDTEND:20270117T031000Z/);
  assert.match(files[1].content,/DTSTART:20270117T050000Z\r\nDTEND:20270117T061000Z/);
  assert.ok(files.every(file=>file.content.split("\r\n").every(line=>Buffer.byteLength(line)<=75)));
  assert.match(files[0].content.replace(/\r\n /g,""),/SUMMARY:뮤지컬 헬로카봇/);
  t.mock.timers.setTime(Date.parse("2027-01-17T11:00:00+09:00"));
  assert.doesNotMatch(detail(musical),/11:00 공연 일정 저장/);
  assert.match(detail(musical),/14:00 공연 일정 저장/);
  t.mock.timers.setTime(Date.parse("2027-01-17T14:00:00+09:00"));
  assert.doesNotMatch(detail(musical),/공연 일정 저장|예매 안내/);
});

test("원문 범위가 확실한 방학은 마지막 날을 포함하고 등교·학부모 입장·졸업식은 각각 저장한다",async t=>{
  const {calendarFile}=await import("../src/lib/schedule-file.ts");
  const {eventSessions}=await import("../src/lib/life-timing.ts");
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2027-01-06T12:00:00+09:00")});
  const term=event("ev-016");
  assert.match(detail(term),/12월 31일 ~ 2월 28일 일정 저장/);
  assert.match(calendarFile(term,term.start,"schedule").content,/DTSTART;VALUE=DATE:20261231\r\nDTEND;VALUE=DATE:20270301/);
  const high=event("school-maehol-h-1353496");
  const elementary=event("letter-osanwonil-e-1354398");
  assert.deepEqual(eventSessions(high).map(s=>s.time),["09:30","10:40","11:00"]);
  assert.match(detail(elementary),/1월 7일 10:40 졸업장 수여식 저장/);
  const slot=eventSessions(high)[1];
  const file=calendarFile(high,slot.day,"schedule",slot).content;
  assert.match(file,/DTSTART:20270108T014000Z/);
  assert.doesNotMatch(file,/DTEND/);
  assert.deepEqual(eventSessions({...high,sessions:[{at:"2027-01-08T10:00"},{at:"2027-01-07T11:00:00Z"}]}),[]);
});

test("수영 대기 신청은 1월 6일 하루만 받고 20시가 되면 신청·저장 동작을 닫는다",async t=>{
  const {currentApplication,applicationTiming,isApplication,eventDates,waitlistFor}=await import("../src/lib/life-timing.ts");
  const {calendarFile}=await import("../src/lib/schedule-file.ts");
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2027-01-05T19:59:59+09:00")});
  const course=local.events.find(s=>s.category==="체육 강좌");
  assert.equal(currentApplication(course),course);
  assert.match(eventDates(course),/대기 신청 2027.01.06 06:00 ~ 20:00/);
  t.mock.timers.tick(1000);
  const waiting=currentApplication(course);
  assert.equal(waiting.waiting,true);
  assert.equal(waiting.deadline,"2027-01-06");
  assert.equal(applicationTiming(waiting).upcoming,true);
  assert.ok(isApplication(course));
  assert.match(detail(course),/대기 시작 저장/);
  assert.match(calendarFile(waiting,waiting.apply_from,"opening").content,/DTSTART:20270105T210000Z/);
  assert.match(calendarFile(waiting,waiting.deadline,"deadline").content,/DTSTART:20270106T110000Z/);
  t.mock.timers.setTime(Date.parse("2027-01-06T06:00:00+09:00"));
  assert.doesNotMatch(detail(course),/대기 시작 저장/);
  assert.match(detail(course),/대기 마감 저장/);
  assert.equal(isApplication(course),true);
  t.mock.timers.setTime(Date.parse("2027-01-06T20:00:00+09:00"));
  assert.equal(isApplication(course),false);
  assert.doesNotMatch(detail(course),/대기 시작 저장|대기 마감 저장|대기 신청 안내/);
  assert.equal(waitlistFor({...course,waitlist:{...course.waitlist,closes:course.waitlist.opens}}),undefined);
  assert.equal(waitlistFor({...course,waitlist:{...course.waitlist,day:course.start}}),undefined);
});

test("도로와 동네 사업의 표시 마지막 날은 한국 자정까지 유지하고 접수 기한으로 쓰지 않는다", async () => {
  const { changeIsCurrent } = await import("../src/lib/life-timing.ts");
  const all = data => [...data.roads, ...data.changes];
  const ids = ["chg-daewon2-land", "chg-sinjang2-hall", "chg-naesammi-drains",
    "chg-namchon-drains", "chg-segyo-fire-road", "chg-busan-reservoir"];
  const items = [...local.roads, ...local.changes.filter(row => ids.includes(row.id))];
  assert.equal(items.length, 5 + ids.length);
  const days = new Map();
  async function has(day, id) {
    if (!days.has(day)) days.set(day, new Set(all(await loadNeighborhood(day)).map(item => item.id)));
    return days.get(day).has(id);
  }
  for (const row of items) {
    assert.ok(row.visible_until, row.id);
    assert.ok(!row.deadline && !row.bid_closes_at, row.id);
    const last = new Date(row.visible_until + "T23:59:59.999+09:00");
    const next = new Date(last.getTime() + 1);
    const tomorrow = new Date(Date.parse(row.visible_until) + 86400000).toISOString().slice(0,10);
    assert.ok(await has(row.visible_until,row.id), row.id);
    assert.equal(await has(tomorrow,row.id),false,row.id);
    assert.equal(changeIsCurrent(row,last),true,row.id);
    assert.equal(changeIsCurrent(row,next),false,row.id);
    assert.match(detail(row), /www\.osancouncil\.go\.kr\/council\/viewer/);
  }
});

test("서로 다른 기간은 상세에서 분리하고 전체 기간을 하나의 일정으로 저장하지 않는다",async t=>{
  const {eventDates}=await import("../src/lib/life-timing.ts");
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2027-02-19T00:00:00+09:00")});
  for(const [id,dates] of [
    ["welfare-osan-6435","배움놀이터 2027.01.11 – 2027.02.26\n어린이식당 종료 2027.01.11 – 2027.02.05"],
    ["school-sedam-e-1336933","평일 이용 종료 2026.12.31 – 2027.02.17\n휴관 2027.02.18 – 2027.02.26"],
    ["letter-unam-e-1352493","평일 이용 종료 2027.01.06 – 2027.02.18\n이용 제한 2027.02.19 – 2027.02.26"],
  ]){
    const item=event(id);
    assert.equal(eventDates(item),dates+(id==="welfare-osan-6435" ? "\n신청 마감됨 2026.12.21 18:00" : ""));
    const html=detail(item);
    assert.doesNotMatch(html,/일정 저장|마감일 저장|신청 안내/);
    assert.equal(html.split(item.url.replaceAll("&","&amp;")).length,2);
  }
});

test("가족시설 티켓이 열리면 과거 시각을 저장하지 않고 예약·취소 안내와 공연일을 남긴다",async t=>{
  const {onMilestone}=await import("../src/lib/life-timing.ts");
  const {calendarFile}=await import("../src/lib/schedule-file.ts");
  const series=event("family-idream-453");
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2027-01-28T13:59:59+09:00")});
  const point=onMilestone(series,series.milestones.find(m=>m.day==="2027-01-28"));
  assert.match(detail(point),/공연 예매 시작 14:00 일정 저장/);
  assert.match(calendarFile(point,point.start,"schedule").content,/DTSTART:20270128T050000Z/);
  t.mock.timers.tick(1000);
  const html=detail(point);
  assert.doesNotMatch(html,/일정 저장|마감일 저장/);
  assert.match(html,/1월 29일과 30일/);
  assert.match(html,/book_info\.asp.*예약·취소 방법/);
  assert.match(detail(event("family-miniature-59")),/매표·관람 시간/);
});
