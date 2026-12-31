// node --experimental-strip-types --test scripts/check-municipal-calendar.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import welfare from "../src/lib/map/municipal-welfare.json" with {type:"json"};
import libraries from "../src/lib/map/municipal-libraries.json" with {type:"json"};
import culture from "../src/lib/map/municipal-culture.json" with {type:"json"};

registerHooks({
  resolve(id, context, next) {
    if (id.startsWith("@/")) id = new URL("../src/" + id.slice(2) + (id.endsWith(".json") ? "" : ".ts"), import.meta.url).href;
    if (id.endsWith(".json")) return { ...next(id, context), importAttributes: { type:"json" } };
    if (["./life-timing","./service-day"].includes(id)) return next(id + ".ts",context);
    if (context.parentURL?.endsWith("/home-candidate.ts") && id.startsWith("./")) return next(id + ".ts",context);
    if (id === "./place-format") return next(id + ".ts",context);
    return next(id,context);
  },
});

const { municipalCalendar } = await import("../src/lib/municipal-calendar.ts");
const { agendaFor, offsetDate } = await import("../src/lib/event-calendar.ts");
const today = "2026-12-31";
const all = municipalCalendar(today);
const rows = all.filter(i=>i.id.startsWith("sports-"));
const { isApplication } = await import("../src/lib/life-timing.ts");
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
    assert.deepEqual([row.lat,row.lon],[facility.lat,facility.lon]);
  }
});

test("최초 노출 전과 마지막 일정 다음 날은 제외하고 마지막 날까지 같은 ID를 보존한다", () => {
  for (const row of all) {
    const last = row.end ?? row.deadline ?? row.highlights.at(-1).day;
    const visible = date => municipalCalendar(date).some(r=>r.id===row.id);
    const first = row.category === "전시" ? row.start : row.published_at;
    assert.equal(visible(offsetDate(first,-1)),false);
    assert.equal(visible(first),true);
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

test("초등 수영 특강은 본접수와 대기 신청이 각각 만료돼도 수업 기간을 남긴다", () => {
  const item = january.periods.find(r=>r.place==="오산스포츠센터");
  assert.deepEqual([item.start,item.end],["2027-01-11","2027-02-05"]);
  assert.match(item.enrollment,/대기 신청은 6일/);
  const actions = agenda=>agenda.days.flatMap(day=>agenda.byDay.get(day)).filter(e=>e.item.id===item.id);
  assert.deepEqual(actions(january).map(e=>[e.day,...e.labels]),[
    ["2027-01-04","신청 시작 06:00"],["2027-01-05","신청 마감 20:00"],["2027-01-06","대기 신청 06:00–20:00"],
  ]);
  const at = agendaFor(rows,"2027-01-05",new Date("2027-01-05T11:00:00Z"));
  assert.equal(actions(at).length,1);
  assert.equal(actions(at)[0].item.waiting,true);
  const after=agendaFor(rows,"2027-01-06",new Date("2027-01-06T11:00:00Z"));
  assert.deepEqual(actions(after),[]);
  assert.equal(after.periods.filter(row=>row.id===item.id).length,1);
  assert.ok(at.periods.includes(item));
});

test("#86 청소년·도서관·복지관·가족 시설 원문 일곱 건을 각 시설과 행사 자료에 한 번씩 연결한다", async () => {
  const {loadNeighborhood} = await import("../src/lib/local-data.ts");
  const {events} = await loadNeighborhood(today);
  const added = all.filter(i => !i.id.startsWith("sports-") && i.category !== "전시");
  assert.equal(added.length,7);
  assert.equal(new Set(all.map(i=>i.id)).size,all.length);
  assert.equal(new Set(all.map(i=>i.url)).size,all.length);
  for (const item of added) {
    const facility = [...welfare,...libraries].find(i=>i.name===item.place);
    const article = facility.notices.find(i=>i.url===item.url);
    assert.equal(item.published_at,article.date);
    assert.equal(item.checked_at,"2026-12-31");
    assert.equal(item.kind,"event");
    assert.ok(item.address && item.source && item.contact.includes(item.phone));
    assert.deepEqual(events.filter(i=>i.url===item.url).map(i=>i.id),[item.id]);
  }
});

test("#86 30일 지난 모집도 2월 2일까지 마감일과 신청 안내가 남고, 3일 0시부터 제외한다", () => {
  const id = "youth-onycc-242";
  const item = all.find(i=>i.id===id);
  assert.deepEqual([item.apply_from,item.deadline,item.start,item.end],["2026-11-17","2027-02-02",null,null]);
  assert.match(item.summary,/개인 또는 단체 신청서.*onycc1@gmail\.com/);
  assert.match(item.contact,/031-376-6283/);
  const before = new Date("2027-02-02T14:59:59.999Z");
  const agenda = agendaFor(all,"2027-02-02",before);
  assert.ok(isApplication(item,before));
  assert.deepEqual(agenda.byDay.get(item.deadline).filter(e=>e.item.id===id).map(e=>e.labels),[["신청 마감"]]);
  assert.ok(!agenda.periods.includes(item));
  assert.equal(isApplication(item,new Date("2027-02-02T15:00:00Z")),false);
  assert.ok(!municipalCalendar("2027-02-03").some(i=>i.id===id));
});

test("소리울 악기 대여 중단과 신정 휴관, 주말 연장·연체 반납 처리를 구분한다", () => {
  const item = all.find(i=>i.id==="library-soriul-564394");
  assert.deepEqual([item.start,item.end],["2026-12-31","2027-01-03"]);
  assert.match(item.summary,/12월 31일은 연장과 연체 반납도 처리하지 않으며 1월 1일은 휴관/);
  const agenda = agendaFor([item],"2027-01-01",new Date(today+"T12:00+09:00"));
  assert.deepEqual(agenda.periods,[item]);
  assert.deepEqual(agenda.days,["2027-01-02","2027-01-03"]);
  for (const day of agenda.days) assert.deepEqual(agenda.byDay.get(day)[0].labels,["연장·연체 반납 가능"]);
});

test("조기 개방과 복지관 강좌는 월별 한 번만 표시하고 접수 종료 뒤 돌봄 신청을 권하지 않는다", () => {
  const now = new Date(today+"T12:00+09:00");
  const agenda = agendaFor(all,"2027-02-01",now);
  const expected = [
    ["youth-ody-97","2026-12-22","2027-02-26"],
    ["welfare-segyo-3225","2027-01-04","2027-03-26"],
    ["welfare-osan-6435","2027-01-11","2027-02-26"],
  ];
  for (const [id,start,end] of expected) {
    assert.deepEqual(agenda.periods.filter(i=>i.id===id).map(i=>[i.start,i.end]),[[start,end]]);
    assert.ok(agenda.days.every(day=>!agenda.byDay.get(day).some(e=>e.item.id===id)));
  }
  assert.match(all.find(i=>i.id==="youth-ody-97").summary,/평일.*11시.*7시 50분/);
  const segyo = all.find(i=>i.id==="welfare-segyo-3225");
  assert.equal(segyo.phone,"031-290-8510");
  assert.equal(segyo.deadline,null);
  const care = all.find(i=>i.id==="welfare-osan-6435");
  assert.match(care.summary,/어린이식당.*2월 5일/);
  assert.doesNotMatch(care.summary,/참여 신청|12월 21일|마감입니다/);
  assert.equal(care.deadline_at,"2026-12-21T18:00:00+09:00");
  assert.equal(isApplication(care,now),false);
});

test("시설 일정 모두 원문 기관 좌표와 연결하고 동명이거나 같은 주소인 곳은 섞지 않는다", () => {
  for (const record of all) {
    const venue = [...welfare,...culture,...libraries].find(f=>f.name===record.place);
    assert.ok(venue.lat>=37.12 && venue.lon>=127 && venue.lat<37.22 && venue.lon<127.12);
    assert.deepEqual([record.lat,record.lon],[venue.lat,venue.lon]);
    assert.equal(record.address,venue.address);
    assert.ok(venue.coordSource);
    if (record.category === "전시") {
      assert.ok(venue.sources.includes(record.url));
      continue;
    }
    const notice=venue.notices.find(n=>n.url===record.url);
    // The January visitor notice remains valid after the last Monday closure.
    const until = record.id === "family-miniature-59" ? "2027-01-31" :
      record.end ?? record.deadline ?? record.highlights.at(-1).day;
    assert.equal(notice.through,until,record.id);
  }
  assert.equal(all.find(a=>a.place==="죽미체육공원").lat,37.1791853);
  assert.equal(all.find(a=>a.id==="welfare-segyo-3225").phone,"031-290-8510");
});

test("15개 시설 일정의 행정동은 대조한 도로명과 좌표 경계에 일치하고 신청 대상과 구분된다", async () => {
  const { homeDistrict } = await import("../src/lib/home-candidate.ts");
  const expected = new Map([
    ["오산아이드림센터", ["양산로410번길 20 (양산동)","세마동"]],
    ["오산미니어처빌리지", ["북삼미로 12 (내삼미동)","신장2동"]],
    ["오산시립미술관", ["현충로 100","중앙동"]],
    ["오산스포츠센터", ["경기동로 33","중앙동"]],
    ["오산오색문화체육센터", ["오산천로 271","중앙동"]],
    ["오산종합사회복지관", ["현충로 104","중앙동"]],
    ["원동초 스포츠센터", ["오산로 92","대원1동"]],
    ["오산남부청소년문화의집", ["오산로132번길 28-5","대원1동"]],
    ["오산시 소리울도서관", ["경기대로 102-25","대원1동"]],
    ["세교복지타운 수영장", ["수청로 192","신장1동"]],
    ["죽미체육공원", ["수청로 204-26","신장1동"]],
    ["꿈빛나래청소년문화의집", ["청학로 125","신장1동"]],
    ["오산세교종합사회복지관", ["수청로 192 4층","신장1동"]],
  ]);
  assert.equal(all.length, 15);
  assert.deepEqual(new Set(all.map(i => i.place)), new Set(expected.keys()));
  for (const item of all) {
    const [address, dong] = expected.get(item.place);
    assert.equal(item.address, "경기도 오산시 " + address);
    assert.equal(item.dong, dong, item.place);
    assert.equal(homeDistrict(item.lon, item.lat), dong, item.place);
  }
  assert.equal(all.find(i => i.id === "youth-onycc-242").audience, "오산시 9~24세 청소년");
  assert.match(all.find(i => i.category === "체육 강좌").audience, /오산시 거주자이거나 오산시 학교/);
});

test("두 가족 시설은 1월 휴관일과 회차를 구분하고 티켓 판매에 임의 마감 시간을 두지 않는다", () => {
  const family = all.filter(r => r.id.startsWith("family-"));
  assert.equal(family.length, 2);
  const now = new Date("2027-01-01T00:00:00+09:00");
  const agenda = agendaFor(family, "2027-01-01", now);
  const entries = day => agenda.byDay.get("2027-01-" + day) ?? [];
  for (const day of ["01","04","11","18","25"]) {
    assert.deepEqual(entries(day).map(e => e.labels), [["휴관"],["휴관"]]);
  }
  assert.deepEqual(entries("05")[0].labels, ["종일제 09:00~17:30"]);
  for (const day of ["06","07","08"]) assert.deepEqual(entries(day)[0].labels, ["평일 2부제"]);
  for (const [day, program, time] of [
    ["15","2월 자유놀이","09:00"], ["26","레스토랑","14:00"],
    ["27","방송댄스","14:00"], ["28","공연","14:00"],
  ]) {
    const [point] = entries(day);
    assert.equal(entries(day).length, 1);
    assert.deepEqual(point.labels,[program + " 예매 시작 " + time]);
    assert.equal(point.action, true);
    assert.equal(point.event, false);
    assert.equal(point.item.event_at, "2027-01-" + day + "T" + time + ":00+09:00");
    assert.equal(point.item.deadline_at, undefined);
    assert.equal(isApplication(point.item, now), false);
    assert.equal(point.item.id, "family-idream-453");
  }
  assert.equal(entries("29")[0].action,false);
  assert.equal(entries("29")[0].event,true);
  assert.deepEqual(entries("29")[0].labels, ["공연일"]);
  assert.deepEqual(entries("30")[0].labels, ["공연일"]);
  assert.deepEqual(entries("31")[0].labels, ["자전거 1·2부"]);
  assert.deepEqual(agenda.periods, []);
  const remaining = municipalCalendar("2027-01-26").filter(r=>r.id.startsWith("family-"));
  assert.equal(remaining.length,1);
  assert.deepEqual(remaining[0].milestones.map(r=>r.day),["2027-01-26","2027-01-27","2027-01-28"]);
  assert.ok(!municipalCalendar("2027-02-01").some(r=>r.id.startsWith("family-")));
});

test("#113 미술관 두 전시의 기간과 문의처를 구분하고 게시일·예약·매일 일정은 만들지 않는다", async () => {
  const {loadNeighborhood} = await import("../src/lib/local-data.ts");
  const {periodGroup} = await import("../src/lib/event-calendar.ts");
  const {events} = await loadNeighborhood(today);
  const art = events.filter(i=>i.id.startsWith("art-"));
  const museum = culture.find(f=>f.name==="오산시립미술관");
  assert.equal(art.length,2);
  const now = new Date(today+"T12:00:00+09:00");
  for (const [idx, title, start, end, phone] of [
    ["5926","인상주의 시대의 거장 레플리카 展","2026-11-24","2027-02-28","031-379-9940"],
    ["5443","야외컨테이너전 SHOW CON","2026-03-10","2027-01-17","031-379-9944"],
  ]) {
    const item = art.find(i=>i.id==="art-"+idx);
    assert.deepEqual([item.kind,item.category,periodGroup(item),item.place],["event","전시","class",museum.name]);
    assert.deepEqual([item.title,item.start,item.end,item.phone],[title,start,end,phone]);
    assert.equal(item.url,"https://www.osan.go.kr/arts/program/view.do?cCategory=1&idx="+idx+"&mId=0201010000");
    assert.ok(item.contact.includes(phone));
    assert.equal(item.published_at,undefined);
    assert.equal(item.checked_at,"2026-12-31");
    assert.equal(isApplication(item,now),false);
    assert.match(item.summary,/모든 연령.*무료/);
    assert.doesNotMatch(item.summary,/예약/);
    if (idx==="5926") {
      assert.match(item.summary,/제1·2·3전시실.*10:00~18:00.*월요일.*1월 1일.*설날 당일/);
      assert.doesNotMatch(item.summary,/22:00/);
    } else {
      assert.match(item.summary,/야외컨테이너.*상시.*야간 조명.*22:00/);
      assert.doesNotMatch(item.summary,/휴관|월요일|18:00/);
    }
  }
  for (const [date,count] of [[today,2],["2027-01-01",2],["2027-02-01",1],["2027-03-01",0]]) {
    const agenda=agendaFor(art,date,now);
    assert.equal(agenda.periods.length,count);
    assert.deepEqual(agenda.days,[]);
    assert.deepEqual(agenda.notices,[]);
  }
});
