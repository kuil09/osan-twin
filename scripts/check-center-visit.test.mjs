// node --experimental-strip-types --test scripts/check-center-visit.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const src=new URL("../src/",import.meta.url);
registerHooks({
  resolve(id,ctx,next){
    if(!ctx.parentURL?.startsWith(src.href) || !(id.startsWith("@/") || id.startsWith("."))) return next(id,ctx);
    const url=id.startsWith("@/") ? new URL(id.slice(2),src) : new URL(id,ctx.parentURL);
    return id.endsWith(".json") ? {url:url.href,shortCircuit:true,importAttributes:{type:"json"}} : next(url.href+".ts",ctx);
  },
  load(url,ctx,next){
    if(!url.endsWith(".tsx"))return next(url,ctx);
    const {outputText}=ts.transpileModule(readFileSync(new URL(url),"utf8"),{
      fileName:url,compilerOptions:{jsx:ts.JsxEmit.ReactJSX,target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext},
    });
    return {format:"module",source:outputText,shortCircuit:true};
  },
});
const {LifeContent}=await import("../src/components/LifeContent.tsx");
const {loadNeighborhood}=await import("../src/lib/local-data.ts");
const {centerOffice,centerRows,centerVisit,centerOverview}=await import("../src/lib/center-visit.ts");
const {calendarPath,calendarRoute}=await import("../src/lib/calendar-link.ts");
const tables=JSON.parse(readFileSync("src/lib/community-courses.json","utf8"));
const today="2027-01-01";
const centers=(await loadNeighborhood(today)).events.filter(e=>e.community_term);
const find=dong=>centers.find(x=>x.dong===dong);
const show=(item,visit)=>renderToStaticMarkup(createElement(LifeContent,{item,visit}));
const count=html=>html.match(/<li>/g)?.length??0;

test("날짜 링크로 연 7개 동에서 선택한 요일을 먼저 표시하고 월별 상세는 전체 103개 반을 유지한다",()=>{
  const monday={"중앙동":6,"대원1동":12,"대원2동":4,"남촌동":8,"신장1동":3,"세마동":6,"초평동":9};
  assert.equal(centers.length,7);
  for(const item of centers){
    const path=calendarPath({view:"periods",date:"2027-01-04",group:"class",periodDay:true},today,item.id);
    const route=calendarRoute(path);
    assert.equal(route.entry,item.id);
    assert.ok(route.periodDay);
    const html=show(item,route.date);
    assert.match(html,/aria-pressed="true"[^>]*>1월 4일\(월\) 기준/);
    assert.match(html,/aria-pressed="false"[^>]*>전체</);
    assert.equal(count(html),monday[item.dong],item.dong);
    const table=tables[item.id];
    assert.equal(centerRows(table,"전체",centerVisit(item,route.date)).length,table.rows.length);
    assert.equal(count(show(item)),table.rows.length);
    const sunday=show(item,"2027-01-31");
    assert.equal(count(sunday),0);
    assert.match(sunday,table.samples?/대표 강좌 중 일요일 수업이 없어요/:/공고 시간표에 일요일 수업이 없어요/);
  }
  assert.equal(centers.reduce((sum,item)=>sum+count(show(item)),0),103);
});

test("대표 강좌 첫 수업과 공휴일, 앞뒤 기간을 구분하고 정규 수업 확정을 단정하지 않는다",()=>{
  const item=find("신장1동");
  const firstDay=show(item,"2027-01-04");
  assert.match(firstDay,/라인댄스/);
  assert.match(firstDay,/통기타\(입문\)/);
  assert.doesNotMatch(firstDay,/<b>요가<\/b>/);
  assert.match(firstDay,/재료비 123,500원 별도/);
  assert.match(show(item,"2027-01-05"),/<b>요가<\/b>/);
  assert.doesNotMatch(show(item,"2027-01-05"),/<b>노래교실<\/b>/);
  assert.match(show(item,"2027-01-06"),/<b>노래교실<\/b>/);
  assert.match(show(item,"2027-02-09"),/설날 대체공휴일 · 공휴일 수업 여부는 센터에 확인/);
  for(const date of ["2027-01-01","2027-04-27"]){
    assert.match(show(item,date),/운영 기간에 포함되지 않는 날/);
    assert.equal(count(show(item,date)),0);
  }
  assert.equal(centerVisit(item,"2027-02-29"),undefined);
  const table={rows:[{name:"검증",when:"화",first:"2027-01-12",last:"2027-01-19",room:""}]};
  const on=date=>centerRows(table,"선택일",centerVisit(item,date));
  assert.equal(on("2027-01-05").length,0);
  assert.match(on("2027-01-12")[0].slots[0],/시간은 센터에 문의/);
  assert.equal(on("2027-01-19").length,1);
  assert.equal(on("2027-01-26").length,0);
});

test("반별 복수 시간표에서 다른 요일 시간을 빼고 초평 월요일의 미확정 반은 제외한다",()=>{
  const table=tables[find("대원1동").id];
  const harmonica=weekday=>centerRows(table,weekday).find(r=>r.name==="하모니카").slots;
  assert.deepEqual(harmonica("화"),["화 10:00–12:00"]);
  assert.deepEqual(harmonica("목"),["목 13:00–15:00"]);
  assert.doesNotMatch(show(find("초평동"),"2027-01-04"),/<b>우쿨렐레\(야간\)<\/b>/);
  assert.match(show(find("초평동"),"2027-01-06"),/수\(공고\) 19:00–21:00/);
  assert.match(show(find("남촌동"),"2027-01-04"),/강의실은 센터에 문의/);
});

test("주관 센터 주소는 좌표와 이름이 모두 맞을 때만 연결하고 교회와 목적지를 분리한다",()=>{
  for(const item of centers){
    const office=centerOffice(item);
    const html=show(item);
    assert.ok(html.includes(office.address));
    assert.ok(html.includes("link/to/"+encodeURIComponent(office.name)+","+item.lat+","+item.lon));
    assert.equal(centerOffice({...item,lat:item.lat+0.00001}),undefined);
    assert.equal(centerOffice({...item,place:"이름 불일치"}),undefined);
  }
  assert.match(show(find("남촌동")),/청학로 80, 남촌동 복합청사/);
  const daewon=find("대원2동");
  const html=show(daewon);
  assert.equal(html.match(/map.kakao.com\/link\/to\//g).length,3);
  assert.match(html,/더테라스퀘어 가동 1층/);
  assert.match(html,/더테라스퀘어 나동/);
  for(const {venue,room} of tables[daewon.id].rows.filter(r=>r.venue)){
    assert.ok(html.includes("link/to/"+encodeURIComponent(room)+","+venue.lat+","+venue.lon));
  }
});

test("7개 동 목록은 월간 운영과 날짜별 요일 시간표·공휴일·대표 강좌를 구분한다",()=>{
  assert.equal(centerOverview(centers),undefined);
  assert.equal(centerOverview(centers,"2027-01-03"),undefined);
  const monday=centerOverview(centers,"2027-01-04");
  assert.equal(monday.total,48);
  assert.equal(monday.counts.get("center-2027-daewon1"),12);
  assert.equal(monday.counts.get("center-2027-sinjang1"),3);
  assert.match(monday.samples,/중앙동/);
  assert.match(monday.samples,/신장1동/);
  const sunday=centerOverview(centers,"2027-01-31");
  assert.equal(sunday.total,0);
  assert.match(sunday.caption,/일요일 수업이 없어요/);
  assert.match(centerOverview(centers,"2027-02-09").holiday,/설날 대체공휴일/);
});

test("중앙동 경기민요는 공통 운영 기간을 넘긴 4월 27일과 29일에만 수업으로 집계한다",()=>{
  const jung=find("중앙동");
  for(const date of ["2027-04-27","2027-04-29"]){
    const html=show(jung,date);
    assert.equal(count(html),1);
    assert.match(html,/<b>경기민요<\/b>/);
    assert.match(html,/LFT0030041/);
  }
  for (const date of ["2027-04-24","2027-04-25","2027-04-26","2027-04-28"]) {
    assert.equal(centerVisit(jung,date).inTerm,false);
    assert.equal(count(show(jung,date)),0);
  }
  assert.equal((show(jung).match(/교육포털 시간표 ↗/g)??[]).length,12);
});

test("전체 회차를 대조한 14개 반은 요일표보다 413개 수업일을 우선한다",()=>{
  const plans=JSON.parse(readFileSync("src/lib/community-lessons.json","utf8"));
  const rows=Object.values(tables).flatMap(t=>t.rows);
  assert.equal(Object.keys(plans).length,14);
  assert.equal(Object.values(plans).flat().length,413);
  for(const [code,days] of Object.entries(plans)){
    const row=rows.find(r=>r.code===code);
    assert.equal(days[0],row.first);
    assert.equal(days.at(-1),row.last);
    assert.deepEqual(days,[...new Set(days)].sort());
    for (const [index,date] of days.entries()) {
      const visit=centerVisit({start:row.first,end:row.last},date);
      assert.equal(centerRows({rows:[row]},"선택일",visit)[0]?.session,index+1,code+" "+date);
    }
  }
  const jung=find("중앙동"), sinjang=find("신장1동");
  for(const d of ["15","17"]) {
    assert.doesNotMatch(show(jung,"2027-02-"+d),/<b>댄스스포츠<\/b>/);
    assert.match(show(jung,"2027-02-"+d),/<b>라인댄스<\/b>/);
  }
  const substitute=show(jung,"2027-02-09");
  assert.match(substitute,/캘리그라피/);
  assert.match(substitute,/대체공휴일/);
  assert.doesNotMatch(substitute,/<b>단요가<\/b>|<b>경기민요<\/b>/);
  assert.match(show(sinjang,"2027-02-09"),/이날 예정된 수업이 없어요/);
  assert.match(show(sinjang,"2027-02-08"),/강의계획 6회차/);
  assert.match(show(sinjang,"2027-03-01"),/강의계획 9회차/);
  assert.match(show(jung,"2027-04-29"),/강의계획 33회차/);
  assert.doesNotMatch(show(jung,"2027-04-29"),/요일표 기준/);
});

test("남촌동 통기타 수업과 공고 문의를 구분하고 다른 강좌에 번호를 붙이지 않는다",()=>{
  const item=find("남촌동");
  const tue=show(item,"2027-01-05");
  assert.match(tue,/모집공고 문의 031-8036-6555/);
  assert.match(tue,/통기타 수업 문의 031-8036-6278/);
  assert.equal((tue.match(/tel:031-8036-6278/g)??[]).length,1);
  assert.doesNotMatch(show(item,"2027-01-04"),/6278/);
  const table=tables[item.id];
  assert.deepEqual(table.rows.filter(r=>r.name.startsWith("통기타")).map(r=>r.code),table.courseContact.codes);
});
