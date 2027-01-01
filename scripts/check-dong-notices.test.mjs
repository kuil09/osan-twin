// node --experimental-strip-types --test scripts/check-dong-notices.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(id, context, next) {
    if (!context.parentURL?.startsWith(src.href) || !(id.startsWith("@/") || id.startsWith("."))) {
      return next(id, context);
    }
    const u = id.startsWith("@/") ? new URL(id.slice(2), src) : new URL(id, context.parentURL);
    return id.endsWith(".json") ? { url: u.href, shortCircuit: true, importAttributes: { type: "json" } }
      : next(u.href + ".ts", context);
  },
});
const { homeDistrict } = await import("../src/lib/home-candidate.ts");
const { civicPlaces } = await import("../src/lib/map/civic-places.ts");
const { loadNeighborhood } = await import("../src/lib/local-data.ts");
const { isApplication } = await import("../src/lib/life-timing.ts");
const { currentNotices, manualNotices, noticeKey } = await import("../src/lib/live/notice-feed.ts");
const read = file => JSON.parse(readFileSync(new URL("../data/" + file, import.meta.url), "utf8"));
const snapshot = read("local_events.json").items;
const libraries = read("events.json").verified_services.libraries;
const dongs = new Set(civicPlaces.filter(([kind]) => kind === "community_center").map(([, name]) => name.split(" ")[0]));

test("운암초 겨울 도서관 개방은 독서교실 모집과 구분하고 지난 설문·배부 일정은 내린다", () => {
  const rows=[1352493,1352520,1352514,1352277].map(sn=>{
    const matches=manualNotices.filter(item=>item.url.endsWith("nttSn="+sn));
    assert.equal(matches.length,1);
    const row=matches[0];
    assert.equal(row.published_at,sn===1352277?"2026-12-22":"2026-12-23");
    assert.deepEqual([row.dong,row.lat,row.lon],["대원1동",37.14386,127.0762]);
    assert.equal(row.url,"https://unam-e.goehs.kr/unam-e/na/ntt/selectNttInfo.do?mi=6381&bbsId=3178&nttSn="+sn);
    return row;
  });
  const [library,care,snacks,paper]=rows;
  assert.deepEqual([library.start,library.end],["2027-01-06","2027-02-26"]);
  assert.deepEqual(library.period_parts,[
    {label:"평일 이용",start:"2027-01-06",end:"2027-02-18"},
    {label:"이용 제한",start:"2027-02-19",end:"2027-02-26",restricted:true},
  ]);
  assert.match(library.summary,/평일 09:00~12:00.*공휴일.*2월 8~9일.*12월 28일/);
  assert.ok(!isApplication(library,new Date("2026-12-31T10:00:00+09:00")));
  assert.equal(care.deadline,"2026-12-30");
  assert.ok(!care.deadline_at);
  assert.equal(snacks.deadline,"2026-12-30");
  assert.equal(snacks.deadline_at,"2026-12-30T16:00:00+09:00");
  assert.ok(isApplication(snacks,new Date("2026-12-30T15:59:00+09:00")));
  assert.ok(!isApplication(snacks,new Date("2026-12-30T16:01:00+09:00")));
  assert.equal(paper.end,"2026-12-29");
  assert.match(paper.summary,/대상 학생에게만.*예정/);
  assert.deepEqual(currentNotices(rows,"2026-12-30"),[library,care,snacks]);
  for (const day of ["2026-12-31","2027-01-06","2027-02-18","2027-02-19","2027-02-26"]) {
    assert.deepEqual(currentNotices(rows,day),[library]);
  }
  assert.deepEqual(currentNotices(rows,"2027-02-27"),[]);
});

test("학교 일정의 행정동은 지도 대표점의 행정동과 일치한다", () => {
  const corrected = { "ev-014": "대원1동(원동)", "ev-019": "대원1동(원동)", "ev-023": "대원1동(원동)", "ev-016": "초평동(누읍동)" };
  for (const [id, dong] of Object.entries(corrected)) {
    assert.equal(snapshot.find(x => x.id === id).dong, dong);
  }
  for (const item of snapshot.filter(x => x.category.includes("학사일정"))) {
    assert.equal(homeDistrict(item.lon, item.lat), item.dong.split("(")[0], item.id);
  }
});

test("8개 동에 각각 원문을 열 수 있는 최신 공지가 있으며 다른 동 좌표나 임의의 교실 좌표를 쓰지 않는다", async () => {
  assert.equal(dongs.size, 8);
  for (const today of ["2026-12-31", "2027-01-04"]) {
    const { events } = await loadNeighborhood(today);
    const live = currentNotices(manualNotices, today).filter(n => n.id !== "osan-wings-53491");
    assert.deepEqual(new Set(live.map(n => n.dong)), dongs);
    for (const item of live) {
      const current = events.find(e => e.id === item.id);
      assert.equal(current?.url, item.url, item.id);
      assert.equal(current.dong, homeDistrict(item.lon, item.lat), item.id);
      assert.equal(current.dong, item.dong);
      assert.ok(item.published_at <= item.checked_at && item.published_at <= today);
      const name = item.place.split(" (")[0];
      const location = [...civicPlaces.map(([, name,, lon, lat]) => ({ name, lon, lat })), ...libraries]
        .find(v => v.name.replace(/^오산시 /, "") === name);
      assert.deepEqual([item.lat, item.lon], [location.lat, location.lon], name);
      assert.match(item.url, /^https:\/\/(?:[\w-]+\.goehs\.kr\/[^?]+selectNttInfo\.do\?.*nttSn=|www\.osanlibrary\.go\.kr\/[^?]+bbsPostDetail\.do\?postIdx=)\d+$/);
      assert.doesNotMatch(item.title + item.summary, /명단|선정결과|합격자|010-\d{3,4}-\d{4}|@/);
    }
  }
});

test("수동 확인한 도서관 원문은 통합게시판·지점별 링크가 달라도 한 번만 보인다", async () => {
  const keys = manualNotices.map(item => noticeKey(item.url));
  assert.equal(new Set(keys).size, keys.length);
  assert.equal(snapshot.some(item => keys.includes(noticeKey(item.url))), false);
  const parking = manualNotices.find(n => n.id === "parking-cheonghak-564396");
  const { events } = await loadNeighborhood("2027-01-01", [{
    ...parking, id: "notice-library-564396",
    url: "https://www.osanlibrary.go.kr/cheonghak/bbs/20001/bbsPostDetail.do?postIdx=564396",
  }]);
  const matched = events.filter(e => noticeKey(e.url) === "library:564396");
  assert.equal(matched.length, 1);
  assert.match(matched[0].summary, /주말과 공휴일은 무료/);
  assert.equal(matched[0].deadline, null);
});

test("추가 접수와 기존 수강생 일정, 개방과 휴관을 구분하고 종료한 공지는 내린다", async () => {
  const events = (await loadNeighborhood("2027-01-04")).events;
  const entry = id => events.find(e => e.id === id);
  const date = new Date("2027-01-04T10:00:00+09:00");
  const care = entry("school-sucheong-e-1354317");
  assert.ok(isApplication(care, date));
  assert.equal(care.deadline, "2027-01-04");
  assert.ok(!care.deadline_at);
  assert.match(care.audience, /두 자녀 이상/);
  assert.ok(!isApplication(entry("letter-uncheon-e-1354063"), date));
  assert.match(entry("letter-maehol-m-1353472").title, /휴관/);
  assert.match(entry("letter-maru-h-1354460").summary, /1월 27~28일은 쉬어요/);
  assert.ok(!(await loadNeighborhood("2027-01-05")).events.some(e => e.id === care.id));
  assert.ok(!(await loadNeighborhood("2027-01-09")).events.some(e => e.id === "school-maehol-h-1353496"));
  assert.equal(currentNotices(manualNotices, "2027-03-01").length, 0);
});

test("오산청년봉사단은 모집일과 마감일만 쓰고 거주지·활동일·시각·좌표를 추정하지 않는다", async () => {
  const id = "osan-wings-53491";
  const entry = manualNotices.find(n => n.id === id);
  assert.equal(entry.published_at, "2026-12-09");
  assert.equal(entry.apply_from, "2026-12-09");
  assert.equal(entry.deadline, "2027-01-15");
  assert.match(entry.audience, /활동하려는 19~39세/);
  assert.match(entry.summary, /붙임 1·2/);
  for (const field of ["lat","lon","dong","place","start","end","apply_at","deadline_at"]) assert.equal(entry[field],undefined);
  const url = new URL(entry.url);
  assert.equal(url.origin,"https://eminwon.osan.go.kr");
  assert.equal(url.searchParams.get("not_ancmt_mgt_no"),"53491");
  assert.deepEqual(currentNotices([entry],"2026-12-08"),[]);
  const duplicate = {...entry,id:"notice-duplicate",url:entry.url+"#body"};
  const live = (await loadNeighborhood("2027-01-15",[duplicate])).events.filter(e=>noticeKey(e.url)===noticeKey(entry.url));
  assert.deepEqual(live.map(e=>e.id),[id]);
  assert.ok(isApplication(live[0],new Date("2027-01-15T10:00:00+09:00")));
  assert.ok(!(await loadNeighborhood("2027-01-16")).events.some(e=>e.id===id));
});

test("8개 동에서 자동으로 읽었던 게시판 글은 숨기고 각 센터의 직접 공지 주소를 유지한다", async () => {
  const offices = JSON.parse(readFileSync(new URL("../src/lib/map/municipal-offices.json", import.meta.url), "utf8"));
  const urls = new Set();
  const legacy = [...dongs].map((dong, i) => {
    const office = offices.find(item => item.name === dong + " 행정복지센터");
    assert.match(office.noticeUrl, /^https:\/\/www\.osan\.go\.kr\/csc\/contents\.do\?mId=\d{10}$/);
    urls.add(office.noticeUrl);
    return {
      id: "notice-dong-" + i, title: "이전 글", category: "기관 공지", source: office.name, dong,
      url: "https://www.osan.go.kr/csc/bbs/view.do?bIdx=" + (1234500 + i),
      published_at: "2026-12-30", checked_at: "2026-12-31", summary: "이전 저장본",
    };
  });
  assert.equal(urls.size, 8);
  const today = "2027-01-01";
  assert.deepEqual(currentNotices(legacy, today), []);
  const before = await loadNeighborhood(today);
  const after = await loadNeighborhood(today, legacy);
  assert.deepEqual(after.events.map(x => x.id), before.events.map(x => x.id));
});
