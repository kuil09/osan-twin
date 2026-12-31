// node --experimental-strip-types --test scripts/check-calendar-applications.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const src=new URL("../src/",import.meta.url);
registerHooks({
  resolve(id,ctx,next){
    if(!ctx.parentURL?.startsWith(src.href) || !(id.startsWith("@/") || id.startsWith("."))) return next(id,ctx);
    const url=id.startsWith("@/") ? new URL(id.slice(2),src) : new URL(id,ctx.parentURL);
    return id.endsWith(".json") ? {url:url.href,shortCircuit:true,importAttributes:{type:"json"}} : next(url.href+".ts",ctx);
  },
});
const {agendaFor,applicationCaption}=await import("../src/lib/event-calendar.ts");
const {calendarPath,calendarRoute}=await import("../src/lib/calendar-link.ts");
const {loadNeighborhood}=await import("../src/lib/local-data.ts");
const {events}=await loadNeighborhood("2026-12-31");
const get=id=>events.find(item=>item.id===id);
const at=local=>new Date(local+"+09:00");
const school=get("school-sucheong-e-1354317"),wings=get("osan-wings-53491"),club=get("youth-onycc-242");
const grant=get("ev-003"),housing=get("ev-013");
const now=at("2026-12-31T12:00:00");

test("#119 연말 모집 세 건을 한 번씩 마감순으로 보여주고 원문과 달력의 마감일을 유지한다",()=>{
  for(const date of ["2026-12-31","2027-01-14","2027-02-01"]){
    const a=agendaFor([...events,{...club}],date,now);
    assert.deepEqual(a.applications,[school,wings,club]);
    assert.equal(applicationCaption(club,now),"접수 기간 · 2026.11.17 – 2027.2.2");
    for(const item of a.applications){
      assert.equal(item,get(item.id));
      assert.ok(![...a.inquiries,...a.notices,...a.periods].some(x=>x.id===item.id));
      const path=calendarPath({view:"notices"},a.today,item.id);
      assert.deepEqual(calendarRoute(path),{view:"notices",entry:item.id});
      assert.deepEqual(a.days.filter(day=>a.byDay.get(day).some(e=>e.item===item)),[item.deadline]);
      assert.deepEqual(a.byDay.get(item.deadline).find(e=>e.item===item).labels,["신청 마감"]);
    }
  }
});

test("미래 접수는 시작일부터, 한국시각 마감 시각 또는 날짜 다음 자정에 종료한다",()=>{
  const rows=(when)=>agendaFor([club,housing,grant],"2027-01-01",at(when)).applications;
  assert.deepEqual(rows("2027-01-19T23:59:59"),[club]);
  assert.deepEqual(rows("2027-01-20T00:00:00"),[grant,club]);
  assert.equal(applicationCaption(grant,at("2027-01-20T00:00:00")),"접수 기간 · 1.20 – 1.26 18:00");
  assert.deepEqual(rows("2027-01-26T17:59:59"),[grant,club,housing]);
  assert.equal(applicationCaption(grant,at("2027-01-26T17:59:59")),"접수 기간 · 오늘 18:00 마감");
  assert.deepEqual(rows("2027-01-26T18:00:00"),[club,housing]);
  assert.equal(applicationCaption(grant,at("2027-01-26T18:00:00")),"");
  assert.equal(applicationCaption(club,at("2027-02-02T23:59:59")),"접수 기간 · 오늘 마감");
  assert.deepEqual(rows("2027-02-03T00:00:00"),[housing]);
  assert.deepEqual(rows("2027-02-06T00:00:00"),[]);
});

test("시작 시각을 지키고 같은 날짜는 확인된 마감 시각부터 정렬한다",()=>{
  const scheduled={...grant,apply_at:"2027-01-20T10:00:00+09:00"};
  const noTime={...grant,id:"no-time",deadline_at:null};
  const earlier={...grant,id:"early",deadline_at:"2027-01-26T07:30:00Z"};
  const list=[noTime,scheduled,earlier];
  const date="2027-01-20";
  const before=agendaFor(list,date,at(date+"T09:59:59"));
  assert.deepEqual(before.applications,[earlier,noTime]);
  assert.deepEqual(before.byDay.get(date).find(e=>e.item===scheduled).labels,["신청 시작 10:00"]);
  const opening=at(date+"T10:00:00");
  assert.deepEqual(agendaFor(list,date,opening).applications,[earlier,scheduled,noTime]);
  assert.equal(applicationCaption(scheduled,opening),"접수 기간 · 1.20 10:00 – 1.26 18:00");
});

test("공연·수업·대기 신청과 선착순 잔여 자리 문의, 기간 미상·종료·잘못된 시각을 접수 목록과 섞지 않는다",()=>{
  const course=get("ev-006"),swim=events.find(x=>x.waitlist);
  const other=[course,swim,get("ev-010"),get("parking-cheonghak-564396"),
    {...club,id:"unknown",apply_from:null},{...club,id:"inquiry",deadline:null},
    {...club,id:"invalid",deadline_at:"2027-02-03T09:00:00+09:00"},
    {...club,id:"closed",title:"모집 완료"},{...club,id:"not-published",published_at:"2027-02-03"}];
  const a=agendaFor(other,"2027-01-01",at("2027-01-06T12:00:00"));
  assert.deepEqual(a.applications,[]);
  assert.deepEqual(a.inquiries,[course]);
  assert.ok(a.notices.some(x=>x.id==="inquiry"));
  assert.ok(a.periods.includes(swim));
  assert.ok(a.byDay.get("2027-01-06").some(e=>e.item.waiting));
  for(const item of other)assert.equal(applicationCaption(item,now),"");
});
