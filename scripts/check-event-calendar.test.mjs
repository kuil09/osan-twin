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
const { agendaFor, includesPeriodDay, monthStart, monthDays, offsetDate, formatRange } = await import("../src/lib/event-calendar.ts");
const { periodVisit }=await import("../src/lib/life-timing.ts");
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
  assert.deepEqual(summary(agenda,"ev-009"), [["2027-01-16","공연 11:00 · 14:00 · 16:30"],["2027-01-17","공연 11:00 · 14:00"]]);
  assert.deepEqual(summary(agenda,"ev-010"), [["2027-01-29","예매 마감"],["2027-01-30","공연 17:00"]]);
  for (const id of ["ev-015","ev-022","ev-023"]) {
    assert.deepEqual(summary(agenda,id), [["2027-01-07","학사일정"]]);
  }
  assert.ok(!agenda.periods.some(item => ["ev-009","ev-010","ev-023"].includes(item.id)));
});

test("장기 강좌와 겨울방학은 겹치는 월에 한 번씩만 보이고 접수 시작일은 달력에 남는다", () => {
  const term = event("ev-001"), vacation = event("ev-016"), classItem = event("ev-007");
  const items = [term, vacation, classItem, {...term}, {...classItem}];
  const agenda = agendaFor(items,january,now);
  assert.deepEqual(agenda.periods.map(i=>i.id), ["ev-016","ev-001","ev-007"]);
  assert.deepEqual(agenda.days, ["2027-01-04"]);
  assert.deepEqual(summary(agenda,"ev-007"), [["2027-01-04","신청 시작 10:00"]]);
  assert.equal(agenda.last,"2027-04-29");
  assert.deepEqual(agendaFor(items,"2026-12-31",now).periods, [vacation]);
  assert.deepEqual(agendaFor(items,"2027-04-30",now).periods, [term]);
  assert.deepEqual(agendaFor(items,"2027-05-01",now).periods, []);
  assert.deepEqual(agendaFor(items,january,new Date("2027-01-03T00:00:00+09:00")).periods, [vacation,term,classItem]);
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
  assert.equal(formatRange(event("ev-016"),"2027"),"2026.12.31(목) – 2.28(일)");
});

test("실제 동네 API에 휴관·재개관과 강습일이 포함되고 게시일과 겹치지 않는다", async () => {
  const { eventDates } = await import("../src/lib/life-timing.ts");
  const sports = events.filter(item => item.id.startsWith("sports-"));
  assert.equal(sports.length,6);
  const agenda = agendaFor(events,january,now);
  const rows = agenda.byDay.get(january).filter(e => e.item.id.startsWith("sports-"));
  assert.deepEqual(rows.map(e => e.labels[0]).sort(),["휴관","휴관","재개관 예정"].sort());
  const closed = rows.find(e => e.item.place === "오산스포츠센터").item;
  assert.equal(eventDates(closed,now),"2027.01.01 · 휴관");
  const original=sports.find(item=>item.id===closed.id);
  assert.equal(eventDates(original,now),"휴관 2027.01.01 · 2027.01.03 · 2027.01.17");
  const swimming = sports.find(item => item.category==="체육 강좌");
  assert.deepEqual(summary(agenda,swimming.id),[["2027-01-04","신청 시작 06:00"],["2027-01-05","신청 마감 20:00"],["2027-01-06","대기 신청 06:00–20:00"]]);
  assert.ok(agenda.periods.includes(swimming));
  assert.match(eventDates(swimming,now),/수업 2027.01.11 ~ 2027.02.05/);
});

test("학교 계획안으로 방학 기간을 정정하고 원동초의 등교일을 만들지 않는다",()=>{
  const osan=event("ev-016"),wondong=event("ev-018");
  assert.equal(osan.end,"2027-02-28");
  assert.match(osan.url,/nttSn=1236511/);
  assert.match(osan.source,/계획안/);
  assert.equal(wondong.end,null);
  assert.doesNotMatch(wondong.summary,/1월 2일/);
  const agenda=agendaFor([osan,wondong],january,now);
  assert.deepEqual(agenda.periods,[osan]);
  assert.deepEqual(agenda.days,["2026-12-31"]);
  assert.equal(agendaFor([osan,wondong],"2027-03-01",now).periods.length,0);
});

test("방학·휴관과 관련된 특정일은 원문 한 건에서 생기며 후속 일정 마지막 날까지 남는다",async()=>{
  const original=event("letter-kseong-e-1354395");
  const loan=event("letter-maehol-m-1353472");
  const first=agendaFor([original,loan,loan],"2027-02-01",now);
  assert.deepEqual(first.days,["2027-03-02","2027-03-05"]);
  assert.deepEqual(first.periods,[original,loan]);
  assert.equal(first.last,"2027-03-05");
  assert.deepEqual(first.byDay.get("2027-03-02")[0].labels,["등교 09:00"]);
  assert.equal(first.byDay.get("2027-03-02")[0].item.end,"2027-03-02");
  assert.match(first.byDay.get("2027-03-05")[0].item.title,/반납/);
  assert.equal(first.byDay.get("2027-03-05")[0].item.deadline,undefined);
  for (const [date,want] of [["2027-03-01",2],["2027-03-02",2],["2027-03-03",1],["2027-03-05",1],["2027-03-06",0]]) {
    const items=(await loadNeighborhood(date)).events.filter(n=>[original.id,loan.id].includes(n.id));
    assert.equal(items.length,want);
    assert.equal(new Set(items.map(n=>n.url)).size,items.length);
    const later=agendaFor(items,date,new Date(date+"T12:00:00+09:00"));
    assert.equal(later.periods.length,0);
    assert.equal(later.days.length,want);
    assert.ok(items.every(item=>item.start===item.end && item.event_label));
  }
  assert.equal(original.end,"2027-02-28");
  const bad={...original,milestones:[{...original.milestones[0],day:"2027-03-03"},{...original.milestones[0],day:"2027-02-29",at:null}]};
  assert.deepEqual(agendaFor([bad],january,now).days,[]);
});

test("기간 중의 임시 변경은 해당 날짜만 안내하고 신청 마감으로 분류하지 않는다",()=>{
  const maru=event("letter-maru-h-1354460"), woonam=event("letter-woonam-m-1354553");
  const jan=agendaFor([maru,woonam],january,now);
  assert.deepEqual(jan.days,["2027-01-06","2027-01-27","2027-01-28"]);
  assert.deepEqual(jan.periods,[woonam,maru]);
  for (const day of jan.days) {
    const [entry]=jan.byDay.get(day);
    assert.equal(entry.action,false);
    assert.equal(entry.item.start,day);
    assert.equal(entry.item.end,day);
  }
});

test("기간이 다른 한 공지는 월별 한 건으로 남고 식당·개방 종료일 다음날부터 종료로 표시한다",async()=>{
  const ids=["welfare-osan-6435","school-sedam-e-1336933","letter-unam-e-1352493"];
  const month="2027-02-01";
  const labels=[
    ["2027-02-05","어린이식당","1.11 – 2.5","배움놀이터 1.11 – 2.26"],
    ["2027-02-17","평일 이용","2026.12.31 – 2.17","휴관 2.18 – 2.26"],
    ["2027-02-18","평일 이용","1.6 – 2.18","이용 제한 2.19 – 2.26"],
  ];
  for(const [i,id] of ids.entries()){
    const item=event(id);
    const [last,label,range,other]=labels[i];
    const next=offsetDate(last,1);
    const before=agendaFor(events,month,new Date(last+"T23:59:59.999+09:00"));
    const after=agendaFor(events,month,new Date(next+"T00:00:00+09:00"));
    assert.ok(formatRange(item,"2027",before.today).split("\n").includes(label+" "+range));
    assert.deepEqual(formatRange(item,"2027",after.today).split("\n").sort(),[label+" 종료 "+range,other].sort());
    for(const agenda of [agendaFor(events,january,now),before,after]) {
      assert.deepEqual(agenda.periods.filter(row=>row.url===item.url),[item]);
      assert.equal(rows(agenda,id).length,0);
      assert.equal(agenda.notices.filter(row=>row.id===id).length,0);
    }
  }
  const final=await loadNeighborhood("2027-02-26");
  const ended=await loadNeighborhood("2027-02-27");
  const stale=agendaFor(events,month,new Date("2027-02-27T00:00:00+09:00"));
  for(const id of ids){
    assert.deepEqual(final.events.filter(i=>i.id===id),[event(id)]);
    assert.ok(!ended.events.some(i=>i.id===id));
    assert.ok(!stale.periods.some(i=>i.id===id));
  }
});

test("공유 링크에 등록된 달력 탭, 공개 일정, 유효한 일자만 허용한다", async()=>{
  const {calendarHash,calendarView,calendarRoute,calendarPath}=await import("../src/lib/calendar-link.ts");
  for(const view of ["month","periods","notices"]) {
    assert.equal(calendarView(calendarHash(view)),view);
  }
  const today="2026-12-31";
  for(const [state,entry,hash] of [
    [{view:"month",date:"2027-01-05",periodDay:true},"family-idream-453","#calendar/day/2027-01-05/family-idream-453"],
    [{view:"periods",date:"2027-01-01"},undefined,"#calendar/periods/2027-01"],
    [{view:"periods",date:"2027-01-01",group:"class"},"ev-001","#calendar/periods/2027-01/class/ev-001"],
    [{view:"periods",date:"2027-01-04",periodDay:true},undefined,"#calendar/periods/2027-01-04"],
    [{view:"periods",date:"2027-01-04",periodDay:true,group:"class"},"art-5926","#calendar/periods/2027-01-04/class/art-5926"],
    [{view:"notices"},"parking-cheonghak-564396","#calendar/notices/parking-cheonghak-564396"],
  ]) {
    assert.equal(calendarPath(state,today,entry),hash);
    assert.deepEqual(calendarRoute(hash),entry ? {...state,entry} : state);
  }
  assert.equal(calendarPath({view:"periods",date:today,group:"all"},today),"#calendar/periods");
  assert.equal(calendarPath({view:"month",date:today},today,"개인 이름"),"#calendar");
  for(const fragment of ["#calendar/periods/2027-02-29","#calendar/day/2027-02-29","#calendar/day/2027-01-05/../x",
    "#calendar/periods/2027-13","#calendar/notices/http://example.org","#calendar/periods/2027-04/clinic",
    "#calendar/periods/2027-04/class/name?lat=37","#calendar/periods/0","#calendar/","", "#calendar/house","#calendarfoo"]) {
    assert.equal(calendarView(fragment),undefined);
  }
});

test("선착순 문의는 실제 시작 시각부터 개강 전까지만, 달력과 장기 행사에는 각 날짜만 표시", () => {
  const library=event("ev-006"), center=event("welfare-segyo-3225"), next=event("ev-007");
  const swim=events.find(item=>item.category==="체육 강좌");
  const items=[library,center,library,next,swim,event("ev-003")];
  const first=agendaFor(items,"2026-12-31",now);
  assert.deepEqual(first.inquiries,[center,library]);
  assert.ok(!first.periods.includes(library));
  assert.ok(!rows(first,library.id).length);
  assert.deepEqual(summary(first,next.id),[["2027-01-04","신청 시작 10:00"]]);
  const at=time=>agendaFor(items,january,new Date(time+"+09:00"));
  assert.deepEqual(at("2027-01-04T09:59:59").inquiries,[library]);
  assert.deepEqual(at("2027-01-04T10:00:00").inquiries,[library,next]);
  assert.deepEqual(at("2027-01-12T00:00:00").inquiries,[next]);
  const started=at("2027-01-19T00:00:00");
  assert.deepEqual(started.inquiries,[]);
  for(const c of [center,library,next,swim]){
    assert.equal(started.periods.filter(x=>x.id===c.id).length,1);
    assert.equal(rows(started,c.id).length,0);
  }
  assert.deepEqual(agendaFor([{...library,title:"수강생 모집 결과"}],january,now).inquiries,[]);
});

test("주민자치센터 강좌는 동별 한 건, 운영 기간과 실제 수업·접수는 분리한다", async () => {
  const centers=events.filter(e=>e.community_term);
  const {default:courses}=await import("../src/lib/community-courses.json",{with:{type:"json"}});
  assert.equal(centers.length,7);
  assert.equal(new Set(centers.map(e=>e.dong)).size,7);
  assert.equal(new Set(centers.map(e=>e.url)).size,7);
  assert.deepEqual(Object.keys(courses).sort(),centers.map(e=>e.id).sort());
  assert.equal(Object.values(courses).flatMap(t=>t.rows).length,103);
  for(const entry of centers) {
    assert.equal(entry.place,entry.dong+" 주민자치센터");
    assert.ok(entry.lat && entry.lon && entry.source && entry.checked_at);
    assert.ok(entry.url.startsWith("https://www.osan.go.kr/"));
    assert.match(entry.contact,/031-8036-\d{4}/);
    const {rows}=courses[entry.id];
    assert.equal(new Set(rows.map(r=>r.name)).size,rows.length);
    for (const row of rows) {
      assert.match(row.when,/^[월화수목금].*\d\d:\d\d–\d\d:\d\d$/);
      if(row.code){
        assert.match(row.code,/^LFT\d{7}$/);
        assert.ok(entry.start<=row.first && row.first<=row.last && row.last<=entry.end);
      }
    }
  }
  for(const month of ["01","02","03","04"]){
    const agenda=agendaFor(centers,"2027-"+month+"-01",now);
    assert.equal(agenda.periods.length,7);
    assert.deepEqual(agenda.days,[]);
    assert.deepEqual(agenda.inquiries,[]);
    assert.deepEqual(agenda.notices,[]);
  }
  assert.equal(agendaFor(centers,january,new Date("2027-04-30T00:00:00+09:00")).periods.length,0);
  const extra=agendaFor(centers,"2027-04-27",new Date("2027-04-24T00:00:00+09:00"));
  assert.deepEqual(extra.periods.map(e=>e.id),["ev-001"]);
});

test("#118 선택일과 겹치는 실제 기간만 남기고 강좌 종료일과 중간 공백을 채우지 않는다",async()=>{
  const {exhibitionToday}=await import("../src/lib/life-timing.ts");
  const matches=day=>agendaFor(events,day,now).periods.filter(e=>includesPeriodDay(e,day)).map(e=>e.id);
  const jan4=matches("2027-01-04");
  assert.ok(!jan4.includes("ev-005") && !jan4.includes("ev-007"));
  assert.ok(jan4.includes("ev-001") && jan4.includes("art-5926"));
  const feb=matches("2027-02-27");
  assert.ok(feb.includes("art-5926") && !feb.includes("welfare-osan-6435"));
  assert.ok(matches("2027-03-02").includes("ev-002"));
  assert.ok(!matches("2027-03-03").includes("ev-002"));
  assert.ok(matches("2027-04-23").includes("ev-001"));
  for (const [day,expected] of [[24,false],[25,false],[26,false],[27,true],[28,false],[29,true],[30,false]])
    assert.equal(matches("2027-04-"+day).includes("ev-001"),expected);
  assert.ok(!includesPeriodDay({start:"2027-01-01",end:"2027-01-18",
    period_parts:[{start:"2027-01-01",end:"2027-01-03"},{start:"2027-01-10",end:"2027-01-18"}]},"2027-01-04"));
  const gallery=event("art-5926");
  const viewed=new Date("2027-01-02T13:00:00+09:00");
  assert.equal(exhibitionToday(gallery,viewed),"오늘 18:00까지 관람");
  assert.equal(exhibitionToday(gallery,viewed,"2027-01-04"),"1월 4일 휴관");
  assert.equal(exhibitionToday(gallery,viewed,"2027-01-05"),"1월 5일 10:00–18:00 관람");
  assert.equal(exhibitionToday(gallery,viewed,"2027-03-01"),"");
});

test("학교도서관 방문일은 임시 휴관·이용 제한·공휴일·요일을 구분한다",()=>{
  const maru=event("letter-maru-h-1354460");
  const unam=event("letter-unam-e-1352493");
  const sedam=event("school-sedam-e-1336933");
  const care=event("letter-unam-e-1353113");
  const januaryAgenda=agendaFor(events,january,now);
  for(const day of ["2027-01-27","2027-01-28"]) {
    const alert=periodVisit(maru,day);
    const daily=januaryAgenda.byDay.get(day).find(e=>e.item.id===maru.id);
    assert.equal(alert.text,"도서관 휴관");
    assert.ok(alert.closed);
    assert.ok(daily.labels.includes(alert.text));
    assert.equal(daily.item.visit_hours,undefined);
  }
  assert.equal(periodVisit(maru,"2027-01-26").text,"화요일 · 도서관 휴관");
  assert.equal(periodVisit(maru,"2027-01-25").text,"도서관 08:50–16:50");
  for (const row of [unam,sedam,maru,care]) {
    for(const day of ["2027-01-30","2027-02-08","2027-02-09"]) assert.ok(periodVisit(row,day).closed);
    assert.match(periodVisit(row,"2027-02-09").text,/대체공휴일/);
  }
  assert.equal(periodVisit(unam,"2027-02-18").text,"도서관 09:00–12:00");
  assert.equal(periodVisit(sedam,"2027-02-17").text,"도서관 09:00–12:00 · 13:00–16:00");
  assert.equal(periodVisit(sedam,"2027-02-18").text,"휴관");
  assert.equal(periodVisit(unam,"2027-02-19").text,"이용 제한");
  assert.match(periodVisit(care,"2027-02-10").text,/14:30.*16:30/);
  assert.equal(periodVisit(sedam,"2027-02-27"),undefined);
  assert.equal(periodVisit(maru,undefined),undefined);
  assert.equal(periodVisit(event("ev-001"),"2027-01-04"),undefined);
  assert.equal(periodVisit(event("ev-005"),"2027-01-01").text,"도서관 휴관");
});
