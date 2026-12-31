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
    const live = currentNotices(manualNotices, today);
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
