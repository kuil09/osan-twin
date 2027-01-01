// node --experimental-strip-types --test scripts/check-calendar-applications.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { test } from "node:test";

const src=new URL("../src/",import.meta.url);
registerHooks({
  resolve(id,ctx,next){
    if(!ctx.parentURL?.startsWith(src.href) || !(id.startsWith("@/") || id.startsWith("."))) return next(id,ctx);
    const url=id.startsWith("@/") ? new URL(id.slice(2),src) : new URL(id,ctx.parentURL);
    return id.endsWith(".json") ? {url:url.href,shortCircuit:true,importAttributes:{type:"json"}} : next(url.href+".ts",ctx);
  },
  load(url,ctx,next){
    if(!url.endsWith("/components/ApplicationList.tsx")) return next(url,ctx);
    const {outputText}=ts.transpileModule(readFileSync(new URL(url),"utf8"),{
      fileName:url,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext},
    });
    return {format:"module",source:outputText,shortCircuit:true};
  },
});
const {ApplicationList,applicationListing}=await import("../src/components/ApplicationList.tsx");
const {agendaFor,applicationCaption,calendarDetail,formerAction}=await import("../src/lib/event-calendar.ts");
const {calendarPath,calendarRoute}=await import("../src/lib/calendar-link.ts");
const {loadNeighborhood}=await import("../src/lib/local-data.ts");
const {events}=await loadNeighborhood("2026-12-31");
const get=id=>events.find(item=>item.id===id);
const at=local=>new Date(local+"+09:00");
const school=get("school-sucheong-e-1354317"),wings=get("osan-wings-53491"),club=get("youth-onycc-242");
const grant=get("ev-003"),housing=get("ev-013");
const now=at("2026-12-31T12:00:00");

test("#166 일자리·지원은 접수 기간, 접수 예정, 잔여 자리 문의를 중복 없이 분리한다",()=>{
  const html=renderToStaticMarkup(React.createElement(ApplicationList,{
    items:[...events,{...club}],now,icon:()=>null,location:row=>row.place,
    open:()=>assert.fail("렌더링 중에는 상세를 열지 않는다"),
  }));
  const groups=Object.fromEntries(Array.from(html.matchAll(/<section aria-label="([^"]+)">([\s\S]*?)<\/section>/g),
    ([,label,body])=>[label,[...body.matchAll(/data-entry="([^"]+)"/g)].map(m=>m[1])]));
  assert.deepEqual(Object.keys(groups),["접수 중","접수 예정","신청 문의"]);
  assert.deepEqual(groups["접수 중"],[school.id,wings.id,club.id]);
  assert.deepEqual(groups["신청 문의"],["welfare-segyo-3225","ev-006"]);
  assert.ok(groups["접수 예정"].includes("ev-007"));
  assert.ok(groups["접수 예정"].includes(grant.id));
  const all=Object.values(groups).flat();
  assert.equal(new Set(all).size,all.length);
  assert.match(html,/접수 기간 · 2026.11.17 – 2027.2.2/);
  assert.match(html,/잔여 자리 문의 · 수업 기간/);
  assert.match(html,/신청 시작 2027.01.04 10:00\s+수업 2027.01.19/);
});

test("#166 접수일·시각이 잘못된 공지는 달력에만 남기고 실제 마감 시각부터 지원에서 제외한다",()=>{
  for(const row of [{...club,deadline:"2027-02-29"},{...club,apply_from:"2027-02-03"},
    {...grant,apply_at:"2027-01-19T10:00:00+09:00"},{...grant,deadline_at:"2027-01-27T12:00:00+09:00"}]){
    assert.equal(applicationListing(row,now),undefined);
    assert.deepEqual(agendaFor([row],"2027-01-01",now).notices,[row]);
  }
  assert.equal(applicationListing(grant,at("2027-01-26T17:59:59")),grant);
  assert.equal(applicationListing(grant,at("2027-01-26T18:00:00")),undefined);
});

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

test("전날·지난달 장기 링크는 같은 기간의 오늘 날짜로만 이어지고 공백일은 월별로 연다",()=>{
  const state={view:"periods",date:"2027-01-27",periodDay:true,group:"school"};
  const maru=get("letter-maru-h-1354460");
  const after=at("2027-01-28T00:00:00");
  assert.deepEqual(calendarDetail(maru,maru,state,new Date(+after-1)),{state});
  const resumed=calendarDetail(maru,maru,state,after);
  assert.equal(resumed.state.date,"2027-01-28");
  assert.equal(resumed.state.periodDay,true);
  assert.match(resumed.message,/오늘/);
  assert.equal(calendarDetail(maru,maru,{...state,date:"2027-01-01"},after).state,undefined);
  assert.equal(calendarDetail(maru,maru,state,at("2027-02-26T00:00:00")).state,undefined);
  const central=get("ev-001");
  const month={view:"periods",date:"2027-01-01",group:"class"};
  const resumedMonth=calendarDetail(central,central,month,at("2027-02-01T00:00:00"));
  assert.equal(resumedMonth.state.date,"2027-02-01");
  assert.equal(resumedMonth.state.periodDay,false);
  assert.deepEqual(calendarDetail(central,central,month,after),{state:month});
  const skip=calendarDetail(central,central,{...month,periodDay:true,date:"2027-04-23"},at("2027-04-24T00:00:00"));
  assert.equal(skip.state.periodDay,false);
  assert.match(skip.message,/전체 운영 기간/);
  assert.equal(calendarDetail(central,central,{...month,periodDay:true,date:"2027-04-24"},at("2027-04-27T12:00:00")).state,undefined);
});

test("같은 강좌의 본접수와 대기 신청 마감 직후 복사 대상이 바뀌면 사용자가 직접 선택한다",()=>{
  const course=events.find(row=>row.waitlist);
  const state={view:"month",date:course.deadline};
  const close=at("2027-01-05T20:00:00");
  assert.deepEqual(calendarDetail(course,course,state,new Date(+close-1)),{state});
  const stale=calendarDetail(course,course,state,close);
  assert.equal(stale.state,undefined);
  assert.match(stale.message,/본접수/);
  const {state:day,item:waiting}=stale.next;
  assert.equal(day.date,"2027-01-06");
  assert.equal(waiting.waiting,true);
  assert.equal(calendarDetail(course,course,day,close).state,undefined);
  const waitEnd=at("2027-01-06T20:00:00");
  assert.deepEqual(calendarDetail(course,waiting,day,new Date(+waitEnd-1)),{state:day});
  const over=calendarDetail(course,waiting,day,waitEnd);
  assert.equal(over.state,undefined);
  assert.match(over.message,/대기 신청/);
  assert.equal(over.next.item.id,course.id);
  assert.equal(over.next.state.view,"periods");
  assert.deepEqual(calendarDetail(course,course,over.next.state,waitEnd),{state:over.next.state});
});

test("문의 목록에서 사라진 개강 강좌와 날짜가 지난 접수 시작은 살아 있는 원래 자료로만 연결한다",()=>{
  const notices={view:"notices"};
  const start=at("2027-01-04T00:00:00");
  const classItem=get("welfare-segyo-3225");
  assert.deepEqual(calendarDetail(classItem,classItem,notices,new Date(+start-1)),{state:notices});
  const resumed=calendarDetail(classItem,classItem,notices,start);
  assert.equal(resumed.state,undefined);
  assert.equal(resumed.next.state.view,"periods");
  assert.equal(resumed.next.item.id,classItem.id);
  for (const id of ["ev-003","ev-007"]) {
    const item=get(id), day={view:"month",date:item.apply_from};
    const result=calendarDetail(item,item,day,new Date(+at(day.date+"T00:00:00")+86400000));
    assert.equal(result.state,undefined);
    assert.equal(result.next.item.id,item.id);
    assert.equal(result.next.state.view,"notices");
  }
  const show=get("ev-009"), day={view:"month",date:"2027-01-16"};
  const ended=calendarDetail(show,{...show,session_day:day.date},day,at("2027-01-17T00:00:00"));
  assert.equal(ended.state,undefined);
  assert.equal(ended.next,undefined);
});

test("실제 자료의 목록에 나온 모든 날짜·월·공지는 눌렀을 때 같은 상세로 다시 열 수 있다",()=>{
  for (const stamp of ["2026-12-31T22:00:00","2027-01-05T20:00:00","2027-01-28T07:05:00","2027-02-09T01:00:00"]) {
    const now=at(stamp), today=stamp.slice(0,10);
    const a=agendaFor(events,today,now);
    const valid=(item,state)=>{
      const result=calendarDetail(get(item.id),item,state,now);
      assert.ok(result.state,JSON.stringify([stamp,item.id,state,result.message]));
      const hash=calendarPath(result.state,today,item.id);
      assert.equal(calendarRoute(hash)?.entry,item.id,hash);
    };
    for (const [date,rows] of a.byDay) for (const {item} of rows) valid(item,{view:"month",date});
    for (const item of [...a.notices,...a.inquiries,...a.applications]) valid(item,{view:"notices"});
    for (const item of a.periods) valid(item,{view:"periods",date:today});
  }
});

test("마감 뒤 도착한 주소는 원본과 연결된 다음 동작만 제안한다",()=>{
  const now=at("2027-01-05T20:00:00");
  const course=events.find(row=>row.waitlist);
  const link={view:"month",date:"2027-01-05"};
  assert.equal(formerAction(course,link,new Date(+now-1)),undefined);
  const waiting=formerAction(course,link,now);
  assert.match(waiting.message,/본접수/);
  assert.equal(waiting.next.state.date,"2027-01-06");
  assert.equal(waiting.next.item.waiting,true);
  assert.equal(formerAction(course,{...link,date:"2027-01-03"},now),undefined);
  assert.equal(formerAction(get("ev-009"),{...link,date:"2027-01-16"},at("2027-01-17T00:00:00")),undefined);
  for(const id of ["ev-006","welfare-segyo-3225"]){
    const next=formerAction(get(id),{view:"notices"},at("2027-01-15T00:00:00")).next;
    assert.equal(next.state.view,"periods");
    assert.equal(next.item.id,id);
  }
  const maru=get("letter-maru-h-1354460");
  const changed={view:"periods",date:"2027-01-01",group:"class"};
  assert.equal(calendarDetail(maru,maru,changed,now).state.group,"school");
});
