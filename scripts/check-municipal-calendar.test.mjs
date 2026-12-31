// node --experimental-strip-types --test scripts/check-municipal-calendar.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import culture from "../src/lib/map/municipal-culture.json" with {type:"json"};

registerHooks({
  resolve(id, context, next) {
    if (id.endsWith(".json")) return { ...next(id, context), importAttributes: { type:"json" } };
    if (id.startsWith("@/")) return next(new URL("../src/" + id.slice(2) + ".ts", import.meta.url).href,context);
    if (["./life-timing","./service-day"].includes(id)) return next(id + ".ts",context);
    return next(id,context);
  },
});

const { municipalCalendar } = await import("../src/lib/municipal-calendar.ts");
const { agendaFor, offsetDate } = await import("../src/lib/event-calendar.ts");
const today = "2026-12-31";
const rows = municipalCalendar(today);
const january = agendaFor(rows,"2027-01-01",new Date(today + "T12:00:00+09:00"));

test("6개 일정은 원문과 게시일, 운영기관, 연락처가 일치하고 중복되지 않는다", () => {
  assert.equal(rows.length,6);
  assert.equal(new Set(rows.map(row=>row.id)).size,rows.length);
  assert.equal(new Set(rows.map(row=>row.url)).size,rows.length);
  for (const row of rows) {
    const facility = culture.find(f=>f.name===row.place);
    const notice = facility.notices.find(n=>n.url===row.url);
    assert.equal(row.published_at,notice.date);
    assert.equal(row.source,facility.manager);
    assert.equal(row.checked_at,"2026-12-31");
    assert.equal(row.kind,"event");
    assert.ok(row.contact.includes(facility.phone));
    assert.match(row.url,/^https:\/\/www\.osansports\.or\.kr\/fmcs\/34\?action=read&action-value=[0-9a-f]{32}$/);
    assert.ok(row.title && row.summary && row.address);
    assert.deepEqual([row.lat,row.lon],[null,null]);
  }
});

test("공지 전과 마지막 일정 다음 날은 제외하고 마지막 날까지 같은 ID를 보존한다", () => {
  for (const row of rows) {
    const last = row.end ?? row.highlights.at(-1).day;
    const visible = date => municipalCalendar(date).some(r=>r.id===row.id);
    assert.equal(visible(offsetDate(row.published_at,-1)),false);
    assert.equal(visible(row.published_at),true);
    assert.equal(visible(last),true);
    assert.equal(visible(offsetDate(last,1)),false);
  }
});

test("오산과 세교의 신정 및 정기 휴관은 서로 다르고 죽미는 다목적체육관만 재개관 예정이다", () => {
  const days = place => rows.find(r=>r.place===place && r.highlights);
  for (const [name, dates] of [["오산스포츠센터",["01","03","17"]],["세교복지타운 수영장",["01","10","24"]]]) {
    const item = days(name);
    assert.deepEqual([item.start,item.end,item.deadline],[null,null,null]);
    assert.deepEqual(item.highlights,dates.map(date=>({day:"2027-01-"+date,label:"휴관"})));
    assert.deepEqual(january.days.filter(day=>january.byDay.get(day).some(e=>e.item.id===item.id)),item.highlights.map(h=>h.day));
  }
  const reopened = days("죽미체육공원");
  assert.match(reopened.title,/다목적체육관 재개관 예정/);
  assert.deepEqual(reopened.highlights,[{day:"2027-01-01",label:"재개관 예정"}]);
  assert.equal(january.byDay.get("2027-01-01").length,3);
  assert.deepEqual(january.notices,[]);
  assert.ok(municipalCalendar("2027-01-11").every(r=>!r.highlights || r.highlights.every(h=>h.day>="2027-01-11")));
});

test("원동초 공사와 오색 대관 중단의 대상·기간을 구분하고 매일 반복하지 않는다", () => {
  const won = january.periods.find(r=>r.place==="원동초 스포츠센터");
  const osaek = january.periods.find(r=>r.place==="오산오색문화체육센터");
  assert.deepEqual([won.start,won.end],["2026-12-01","2027-01-31"]);
  assert.match(won.summary,/수영장.*다목적실은 12월.*체육관은 1월/);
  assert.deepEqual([osaek.start,osaek.end],["2027-01-18","2027-03-31"]);
  assert.match(osaek.title,/대·소체육관 대관 중단 예정/);
  for(const entries of january.byDay.values()) assert.ok(entries.every(e=>e.item!==won && e.item!==osaek));
});

test("초등 수영 특강은 접수 시작·마감 시각만 달력에 표시하고 마감 뒤에도 수업 기간은 남긴다", () => {
  const item = january.periods.find(r=>r.place==="오산스포츠센터");
  assert.deepEqual([item.start,item.end],["2027-01-11","2027-02-05"]);
  assert.match(item.summary,/대기 신청은 6일/);
  const actions = agenda=>agenda.days.flatMap(day=>agenda.byDay.get(day)).filter(e=>e.item.id===item.id);
  assert.deepEqual(actions(january).map(e=>[e.day,...e.labels]),[
    ["2027-01-04","신청 시작 06:00"],["2027-01-05","신청 마감 20:00"],
  ]);
  const at = agendaFor(rows,"2027-01-05",new Date("2027-01-05T11:00:00Z"));
  assert.deepEqual(actions(at),[]);
  assert.ok(at.periods.includes(item));
});
