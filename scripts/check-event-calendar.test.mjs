// node --experimental-strip-types --test scripts/check-event-calendar.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(id, context, next) {
    const json = id.endsWith(".json");
    if (id.startsWith("@/")) id = new URL("../src/" + id.slice(2) + (json ? "" : ".ts"), import.meta.url).href;
    if (["./life-timing","./service-day","./place-format"].includes(id)) id += ".ts";
    return json ? { ...next(id, context), importAttributes: { type: "json" } } : next(id, context);
  },
});
const { agendaFor, monthStart, monthDays, offsetDate, formatRange } = await import("../src/lib/event-calendar.ts");
const { loadNeighborhood } = await import("../src/lib/local-data.ts");
const { events } = await loadNeighborhood("2026-12-31");
const now = new Date("2026-12-31T12:00:00+09:00");
const january = "2027-01-01";
const event = id => {
  const found = events.find(item => item.id === id);
  assert.ok(found, "공개 일정 누락 " + id);
  return found;
};
const rows = (agenda,id) => agenda.days.flatMap(day => agenda.byDay.get(day)).filter(row => row.item.id === id);
const summary = (agenda,id) => rows(agenda,id).map(row => [row.day, ...row.labels]);

test("실제 공연은 1~2일만, 예매 마감은 별도 날짜에, 학사일정은 해당 학교별로 표시한다", () => {
  const agenda = agendaFor(events, january, now);
  assert.deepEqual(summary(agenda,"ev-009"), [["2027-01-16","공연"],["2027-01-17","공연"]]);
  assert.deepEqual(summary(agenda,"ev-010"), [["2027-01-29","예매 마감"],["2027-01-30","공연"]]);
  for (const id of ["ev-015","ev-022","ev-023"]) {
    assert.deepEqual(summary(agenda,id), [["2027-01-07","학사일정"]]);
  }
  assert.ok(!agenda.periods.some(item => ["ev-009","ev-010","ev-023"].includes(item.id)));
});

test("장기 강좌와 3일 방학은 겹치는 월에 한 번씩만 보이고 접수 시작일은 달력에 남는다", () => {
  const term = event("ev-001"), vacation = event("ev-016"), classItem = event("ev-007");
  const items = [term, vacation, classItem, {...term}, {...classItem}];
  const agenda = agendaFor(items,january,now);
  assert.deepEqual(agenda.periods.map(i=>i.id), ["ev-016","ev-001","ev-007"]);
  assert.deepEqual(agenda.days, ["2027-01-04"]);
  assert.deepEqual(summary(agenda,"ev-007"), [["2027-01-04","신청 시작 10:00"]]);
  assert.equal(agenda.last,"2027-04-23");
  assert.deepEqual(agendaFor(items,"2026-12-31",now).periods, [vacation]);
  assert.deepEqual(agendaFor(items,"2027-04-30",now).periods, [term]);
  assert.deepEqual(agendaFor(items,"2027-05-01",now).periods, []);
  assert.deepEqual(agendaFor(items,january,new Date("2027-01-03T00:00:00+09:00")).periods, [term,classItem]);
});

test("게시일만 있는 청학도서관 주차 안내를 행사로 넣지 않고, 같은 공지는 한 번만 표시한다", () => {
  const parking = event("parking-cheonghak-564396");
  const agenda = agendaFor([parking,{...parking}],january,new Date("2026-12-24T12:00:00+09:00"));
  assert.deepEqual(agenda.notices,[parking]);
  assert.deepEqual(agenda.days,[]);
  assert.deepEqual(agenda.periods,[]);
});

test("연말연시 안내에서 제목·공휴일로 휴관을 추정하지 않고, 검증한 기간 내 특수일만 표시한다", () => {
  const article = event("ev-005");
  const plain = {...article, highlights:[]};
  assert.deepEqual(agendaFor([plain],january,now).days,[]);
  const point = {day:january,label:"신정 휴관"};
  const special = {...article, highlights:[point,point,{...point,day:"2027-01-04"},{...point,day:"2027-02-29"}]};
  const agenda = agendaFor([special],january,now);
  assert.deepEqual(agenda.periods,[special]);
  assert.deepEqual(agenda.days,[january]);
  assert.deepEqual(summary(agenda,special.id),[[january,point.label]]);
  assert.deepEqual(agendaFor([special],january,new Date("2027-01-01T15:00:00Z")).days,[]);
});

test("청소년 장학사업은 한국시각 18시 정각, 시각 미지정 전세임대 신청은 다음날 0시에 닫힌다", () => {
  const scholarship = event("ev-003"), rent = event("ev-013");
  const before = agendaFor([scholarship],january,new Date("2027-01-26T08:59:59.999Z"));
  assert.deepEqual(summary(before,scholarship.id),[["2027-01-26","신청 마감 18:00"]]);
  const at = agendaFor([scholarship],january,new Date("2027-01-26T09:00:00Z"));
  assert.deepEqual([at.days,at.notices,at.periods],[[],[],[]]);
  const evening = agendaFor([rent],january,new Date("2027-02-05T14:59:59.999Z"));
  assert.deepEqual(summary(evening,rent.id),[["2027-02-05","신청 마감"]]);
  const midnight = agendaFor([rent],january,new Date("2027-02-05T15:00:00Z"));
  assert.equal(midnight.today,"2027-02-06");
  assert.deepEqual(midnight.days,[]);
});

test("같은 날 신청 시작·마감과 행사는 한 행에 합치고, 마감 시각 뒤에는 행사만 유지한다", () => {
  const day = "2027-01-26";
  const base = event("ev-003");
  const combined = {...base,apply_from:day,start:day,end:day};
  const agenda = agendaFor([{...event("ev-009"),start:day,end:day}, combined,{...combined}],january,now);
  const entries = agenda.byDay.get(day);
  assert.equal(entries.length,2);
  assert.equal(entries[0].item.id,combined.id);
  assert.equal(entries[0].action,true);
  assert.equal(entries[0].event,true);
  assert.deepEqual(entries[0].labels.toSorted(),["신청 시작","신청 마감 18:00","행사"].toSorted());
  const expired = agendaFor([combined],january,new Date("2027-01-26T09:00:00Z"));
  assert.deepEqual(summary(expired,combined.id),[[day,"행사"]]);
  assert.equal(rows(expired,combined.id)[0].action,false);
});

test("일정 없이 검증된 특수일만 있는 글은 그 날짜에만 노출한다", () => {
  const item = {...event("ev-005"),start:null,end:null,highlights:[{day:january,label:"신정 휴관"}]};
  const agenda = agendaFor([item],january,now);
  assert.deepEqual(summary(agenda,item.id),[[january,"신정 휴관"]]);
  assert.deepEqual(agenda.periods,[]);
  assert.deepEqual(agenda.notices,[]);
});

test("역순 날짜·존재하지 않는 날짜·역순 접수 시각은 달력·장기 행사 대신 공지에만 남긴다", () => {
  const term = event("ev-001"), grant = event("ev-003");
  const cases = [
    {...term,end:"2027-01-02"},
    {...term,start:"2027-02-29"},
    {...term,end:"2027-04-31"},
    {...grant,apply_from:"2027-01-27"},
    {...grant,deadline_at:"2027-01-26T28:00:00+09:00"},
    {...grant,deadline_at:"2027-01-26T16:00:00Z"}, // 1월 27일 01:00 KST
    {...grant,apply_from:grant.deadline,apply_at:"2027-01-26T19:00:00+09:00"},
  ];
  for (const item of cases) {
    const agenda = agendaFor([item],january,now);
    assert.deepEqual(agenda.days,[],JSON.stringify(item));
    assert.deepEqual(agenda.periods,[]);
    assert.deepEqual(agenda.notices,[item]);
    assert.equal(agenda.last,"2026-12-31");
  }
});

test("월 이동·윤일·연도 전환은 브라우저 시간대와 무관하며 연말 기간에는 연도를 표시한다", () => {
  assert.equal(monthStart("2026-12-31",1),january);
  assert.equal(monthStart(january,-1),"2026-12-01");
  assert.equal(monthStart("2028-03-31",-1),"2028-02-01");
  assert.equal(monthDays("2027-02-01").length,28);
  const leap = monthDays("2028-02-28");
  assert.equal(leap.length,29);
  assert.equal(leap.at(-1).date,"2028-02-29");
  assert.equal(offsetDate("2028-02-29",1),"2028-03-01");
  assert.equal(offsetDate("2027-03-01",-1),"2027-02-28");
  const [newYear] = monthDays(january);
  assert.equal(newYear.name,"금");
  assert.equal(newYear.holiday,"신정");
  assert.equal(formatRange(event("ev-016"),"2027"),"2026.12.31(목) – 1.2(토)");
});

test("실제 동네 API에 휴관·재개관과 강습일이 포함되고 게시일과 겹치지 않는다", async () => {
  const { eventDates } = await import("../src/lib/life-timing.ts");
  const sports = events.filter(item => item.id.startsWith("sports-"));
  assert.equal(sports.length,6);
  const agenda = agendaFor(events,january,now);
  const rows = agenda.byDay.get(january).filter(e => e.item.id.startsWith("sports-"));
  assert.deepEqual(rows.map(e => e.labels[0]).sort(),["휴관","휴관","재개관 예정"].sort());
  const closed = rows.find(e => e.item.place === "오산스포츠센터").item;
  assert.equal(eventDates(closed,now),"휴관 2027.01.01 · 2027.01.03 · 2027.01.17");
  const swimming = sports.find(item => item.category==="체육 강좌");
  assert.deepEqual(summary(agenda,swimming.id),[["2027-01-04","신청 시작 06:00"],["2027-01-05","신청 마감 20:00"]]);
  assert.ok(agenda.periods.includes(swimming));
  assert.match(eventDates(swimming,now),/수업 2027.01.11 ~ 2027.02.05/);
});
