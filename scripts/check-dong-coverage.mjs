// node --experimental-strip-types scripts/check-dong-coverage.mjs [YYYY-MM-DD]
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { mock } from "node:test";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(id, context, next) {
    if (!context.parentURL?.startsWith(src.href) || !(id.startsWith("@/") || id.startsWith("."))) return next(id, context);
    const u = id.startsWith("@/") ? new URL(id.slice(2), src) : new URL(id, context.parentURL);
    return id.endsWith(".json") ? { url: u.href, shortCircuit: true, importAttributes: { type: "json" } }
      : next(u.href + ".ts", context);
  },
});
const { loadNeighborhood } = await import("../src/lib/local-data.ts");
const { civicPlaces } = await import("../src/lib/map/civic-places.ts");
const { homeDistrict } = await import("../src/lib/home-candidate.ts");
const { nearbyShops } = await import("../src/lib/nearby-shops.ts");
const { wasteContacts } = await import("../src/lib/waste.ts");
const { shopDirectory, shopListing, homeDistance, SHOP_RADIUS_M } = await import("../src/lib/home-range.ts");
const { boardsFor } = await import("../src/lib/live/notice-feed.ts");
const { isDining, isLocalShop } = await import("../src/lib/public-exposure.ts");
const read = file => JSON.parse(readFileSync(new URL("../" + file, import.meta.url), "utf8"));
const offices = read("src/lib/map/municipal-offices.json");
const centers = civicPlaces.filter(([kind]) => kind === "community_center");
const day = process.argv[2] ?? "2026-12-31";
const at = new Date(day + "T12:00:00+09:00");
assert.equal(at.toISOString().slice(0, 10), day);
async function snapshot() {
  mock.timers.enable({ apis: ["Date"], now: at.getTime() });
  try { return await loadNeighborhood(day); }
  finally { mock.timers.reset(); }
}
const data = await snapshot();
assert.ok(data.pilot && data.places.length && data.waste.length, "저장 자료를 불러오지 못했습니다. 저장소 루트에서 실행하세요.");

const dongs = new Set(read("src/lib/map/district-boundaries.json").features.map(f => f.properties.name));
const boards = Array.from({length: 5}, (_,i) => boardsFor(i)).flat().filter(b => b.kind === "dong");
const common = read("data/osan_life.json").waste_rules[0].doorstep;
assert.equal(common.area, "오산시 전역(관내)");
assert.equal(dongs.size, 8);
assert.equal(centers.length, dongs.size);
assert.equal(new Set(centers.map(c => c[1])).size, dongs.size);

// Only explicit administrative names. A legal dong in parentheses describes
// the address, and a point-in-polygon test may flag conflicts but never fill gaps.
function tags(row) {
  return [...new Set(row.dong.split("·").map(s => s.replace(/\([^()]*\)$/, "").trim()).filter(s => dongs.has(s)))];
}
const dated = row => !!(row.start || row.end || row.deadline || row.apply_from ||
  row.highlights?.length || row.milestones?.length || row.sessions?.length);
const school = row => /가정통신문|학교 공지|학교 학사일정/.test(row.category);
const program = row => /강좌|평생교육|공연|시정·디지털 교육/.test(row.category);
const projects = [...data.roads, ...data.changes.filter(r => !r.bid_closes_at && r.category !== "공동주택 업체 선정")];
const primary = data.places.filter(isLocalShop);
const shops = [...primary, ...nearbyShops];
const nonFood = shops.filter(r => !isDining(r));
const events = data.events;
const verified = [...events, ...projects, ...shops];
assert.equal(new Set(verified.map(r => r.id)).size, verified.length);
const conflicts = verified.filter(row => tags(row).length && row.lat != null && row.lon != null &&
  !tags(row).includes(homeDistrict(row.lon, row.lat)));
const fmt = rows => rows.map(r => r.id).join(", ") || "—";
const unassigned = events.filter(r => !tags(r).length && r.lat != null && r.lon != null);
const problems = [];
const detail = [];
assert.equal(boards.length, dongs.size);
console.log(day + " 12:00 KST · 저장 자료");
console.log("| 행정동 | 센터 | 일정·공지 | 학교 | 강좌·공연 | 개발·도로 | 비음식 가게 | 센터 반경 " + SHOP_RADIUS_M + "m |");
console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const [, name, address, lon, lat] of centers) {
  const dong = name.replace(/ 행정복지센터$/, "");
  const office = offices.filter(row => row.name === name);
  const board = boards.find(row => row.name === name);
  assert.ok(dongs.has(dong) && homeDistrict(lon,lat) === dong, name);
  assert.equal(office.length,1,name);
  assert.ok(office[0].phone && office[0].homepage && board, name);
  assert.equal(new URL(office[0].noticeUrl).searchParams.get("mId"), new URL(board.list).searchParams.get("mId"));
  const named = r => tags(r).includes(dong);
  const local = events.filter(named);
  const activities = local.filter(r => program(r) && dated(r));
  const changes = projects.filter(named);
  const home = { lat, lon };
  const list = shopDirectory(home, primary.map(r => shopListing(r, homeDistance(home,r))), nearbyShops);
  const waste = wasteContacts(address);
  if (!waste.dong) problems.push(dong);
  const counts = [dong, office.length, local.length, local.filter(school).length, activities.length, changes.length,
    nonFood.filter(named).length, list.length];
  console.log("| " + counts.join(" | ") + " |");
  detail.push(dong + " · 센터 주소 수거 " + (waste.dong ? waste.dong + " " + waste.companies[0].name : "전체 목록") +
    " · 강좌·공연 " + fmt(activities) + " · 개발·도로 " + fmt(changes));
}
console.log(detail.join("\n"));
console.log("센터 원문 주소에서 수거업체 우선순위 보류", problems.join(", ") || "—");
console.log("문전 배출", common.area, common.reference_date, common.start_days.join("·"), common.start, common.end_next_day);
console.log("일정·공지 총", events.length, "행정동 명시", events.filter(r => tags(r).length).length,
  "시 전역",events.filter(r => r.dong === "오산시 전역").length, "동 공란",events.filter(r => !r.dong).length);
console.log("행정동 없는 좌표 보유 일정",unassigned.length,fmt(unassigned));
console.log("개발·도로 총", projects.length, "행정동 명시",projects.filter(r=>tags(r).length).length,
  "미분류", fmt(projects.filter(r=>!tags(r).length)));
console.log("기본 가게", primary.length, "추가 디렉터리", nearbyShops.length, "비음식 가게",nonFood.length);
console.log("좌표·행정동 충돌", fmt(conflicts));
assert.equal(conflicts.length,0);
