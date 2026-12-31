// node --experimental-strip-types --test scripts/check-nearby-shops.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { haversineM } from "../src/lib/format.ts";
import { isDining, isLocalShop } from "../src/lib/public-exposure.ts";
import { civicPlaces } from "../src/lib/map/civic-places.ts";

registerHooks({
  resolve(id, context, next) {
    if (id.endsWith(".json")) return { ...next(id, context), importAttributes: { type: "json" } };
    if (context.parentURL?.startsWith(new URL("../src/", import.meta.url).href)) {
      if (id.startsWith("@/")) return next(new URL("../src/" + id.slice(2) + ".ts", import.meta.url).href, context);
      if (id.startsWith(".")) return next(id + ".ts", context);
    }
    return next(id, context);
  },
});
const { homeDistrict } = await import("../src/lib/home-candidate.ts");
const { nearbyShops, shopRows, shopReferences } = await import("../src/lib/nearby-shops.ts");
const read = file => JSON.parse(readFileSync(new URL("../" + file, import.meta.url), "utf8"));
const offices = civicPlaces.filter(([kind]) => kind === "community_center");
const normalize = name => name.toUpperCase().replace(/[^A-Z0-9가-힣]/g, "");
const street = text => text.replace(/^경기도\s*오산시\s*/, "").replace(/\s/g, "")
  .match(/^.+?(?:로|길|동)\d+(?:-\d+)?(?=$|[,(]|\d+층)/)?.[0];

test("8개 행정동마다 센터 근방에서 서로 다른 가게·업종을 찾을 수 있다", () => {
  assert.equal(offices.length, 8);
  const first = new Set();
  for (const [, name, , x, y] of offices) {
    const dong = name.split(" ")[0];
    const near = nearbyShops.filter(s => s.dong === dong)
      .map(s => ({ ...s, distance: haversineM(y, x, s.lat, s.lon) }))
      .filter(s => s.distance <= 900).sort((a, b) => a.distance - b.distance);
    assert.ok(near.length >= 10, dong);
    assert.ok(new Set(near.map(s => s.category)).size >= 6, dong);
    assert.ok(near[0].distance <= (dong === "세마동" ? 100 : 350), dong);
    first.add(near[0].id);
  }
  assert.equal(first.size, 8);
});

test("기존 장소와 중복 없이 실재 상가 좌표, 행정동, 길찾기 기준점을 대조한다", () => {
  const existing = read("data/places.json").items;
  const shops = read("data/stores.json").rows;
  const legacy = new Set(existing.map(r => street(r.address)));
  const names = new Set(existing.concat(...["branches", "marts", "vets", "local-groceries"]
    .map(k => read("src/lib/map/" + k + ".json"))).map(r => normalize(r.name)));
  assert.equal(nearbyShops.length, shopRows.length);
  assert.ok(shopRows.length >= 200);
  for (const field of ["id", "road", "name"]) {
    assert.equal(new Set(shopRows.map(s => s[field])).size, shopRows.length, field);
  }
  for (const [i, s] of nearbyShops.entries()) {
    const row = shopRows[i];
    assert.equal(s.id, row.id);
    assert.ok(!names.has(normalize(s.title)), s.title);
    assert.ok(street(row.road) && !legacy.has(street(row.road)), s.address);
    assert.ok(s.address.startsWith(row.road), s.title);
    assert.equal(homeDistrict(s.lon, s.lat), s.dong, s.title);
    assert.ok(shops.some(([, , lat, lon, dong]) => dong === s.dong &&
      Math.abs(lat - s.lat) < 0.000006 && Math.abs(lon - s.lon) < 0.000006), s.title);
    if (row.landmark) {
      const [, , , lon, lat] = civicPlaces.find(c => c[1] === row.landmark);
      assert.ok(Math.abs(haversineM(s.lat, s.lon, lat, lon) - row.meters) <= 5, s.title);
      assert.ok(s.summary.includes(row.landmark));
    }
  }
});

test("음식점·공공시설과 추정 영업정보를 제외하고 점포별 근거를 유지한다", () => {
  for (const s of nearbyShops) {
    assert.ok(isLocalShop(s) && !isDining(s), s.title);
    assert.equal(s.kind, "place");
    assert.equal(s.hours_text, null);
    assert.equal(s.child_ok, null);
    if (s.title === "경스바이크") assert.equal(s.phone, "070-4120-7493");
    else assert.match(s.phone, /^(?:031-[1-9]\d{2,3}-\d{4})?$/);
    assert.ok(s.source && s.profile.description.length && s.summary && s.profile.asOf <= s.checked_at);
    if (!["경스바이크","드림디포오산점","에덴바이크"].includes(s.title)) assert.match(s.url, /^https:\/\/www\.(data\.go\.kr|osuc\.or\.kr|top50glasses\.com)\//);
    if (s.profile.designation !== "착한가격업소") assert.equal(s.profile.prices.length, 0);
  }
});

test("기존에 빠졌던 착한가격 6곳의 모든 품목별 요금과 원자료 기준일이 일치한다", () => {
  const catalog = read("src/lib/osan-catalog.json").items.find(t => t.id === "3082153");
  const discounted = nearbyShops.filter(s => s.profile.designation === "착한가격업소");
  assert.equal(discounted.length, 6);
  for (const s of discounted) {
    const [, detail, date] = catalog.rows.find(([name]) => name === s.title);
    assert.equal(s.profile.asOf, date);
    assert.equal(s.url, catalog.url);
    assert.deepEqual(s.profile.prices.map(t => t.service + " " + t.price), detail.split(" · ").slice(2));
  }
  assert.match(discounted.find(s => s.title === "까까뽀까").address, /남부대로 464-31,/);
});

test("종량제봉투 판매소는 오산도시공사 목록의 지점명과 도로명·좌표가 일치한다", () => {
  const bags = read("src/lib/bag-stores.json");
  const sellers = shopRows.filter(s => s.evidence === "bags");
  assert.ok(sellers.length >= 70);
  for (const s of sellers) {
    assert.equal(s.industry, "편의점");
    assert.ok(bags.rows.some(r => r.name === s.name && r.road === s.road && r.lat === s.lat && r.lon === s.lon));
    assert.match(nearbyShops.find(t => t.id === s.id).summary, /재고/);
  }
});

const { shopListing, shopDirectory } = await import("../src/lib/home-range.ts");
const { openState } = await import("../src/lib/live/hours.ts");
test("경스바이크는 목록에서만 요일별 영업과 점심시간을 구분한다", () => {
  const [s] = nearbyShops.filter(s => s.hours);
  assert.deepEqual(nearbyShops.filter(s => s.hours).map(s => s.title), ["경스바이크"]);
  assert.equal(s.url, "https://duck3312.cafe24.com/");
  assert.equal(s.extra_url, "https://www.giant-bicycles.com/kr/clickcollect");
  assert.equal(s.checked_at, "2026-12-31");
  assert.match(s.address, /경기대로 320, 1층/);
  const listed = shopDirectory(s, [], nearbyShops).find(item => item.id === s.id);
  const at = day => new Date("2027-01-" + day + ":00+09:00");
  for (const [day, phase] of [["01T14:00","unknown"], ["03T11:59","open"], ["03T12:00","pause"],
    ["03T13:00","open"], ["03T19:00","ended"], ["04T11:00","off"], ["05T19:59","open"], ["05T20:00","ended"]]) {
    const state = openState(listed.hours, at(day), listed.breaks);
    assert.equal(state.phase, phase, day);
    assert.equal(shopListing(s, 0, at(day)).open, state.open);
  }
});

test("전화와 거래 안내는 확인된 지점에만 연결하고 영업시간은 비워 둔다", () => {
  for (const [name, road, tel, host, note] of [
    ["드림디포오산점", /성호대로 129, 대신증권빌딩 지하 1층/, "031-378-6155", "www.dreamdepot.co.kr", /문화누리카드로 결제할 수 없/],
    ["에덴바이크", /청학로 56$/, "031-377-8761", "www.glnco.co.kr", /지엘앤코 자전거 대리점/],
  ]) {
    const s = nearbyShops.find(s => s.title === name);
    assert.match(s.address, road);
    assert.equal(s.phone, tel);
    assert.equal(new URL(s.url).hostname, host);
    assert.match(s.summary, note);
    assert.equal(s.checked_at, "2026-12-31");
    assert.equal(shopListing(s, 0).open, null);
  }
});

test("쿠우쿠우의 매장·놀이시설 근거를 구분하고 공휴일과 음식 마감은 추정하지 않는다", () => {
  const s = read("data/places.json").items.find(s => s.id === "pl-025");
  const hours = read("src/lib/live/restaurant-hours.json").find(row => row.id === s.id);
  assert.ok(isDining(s) && isDining({traits:[s.category]}));
  assert.equal(s.phone, "031-376-6274");
  assert.match(s.address, /성호대로 122, 메디칼프라자 5층/);
  assert.match(s.specialty, /퇴장/);
  assert.ok(s.kid_friendly && s.kid_friendly_url.includes("15128240"));
  assert.equal(s.url, hours.url);
  assert.equal(s.checked_at, hours.checked_at);
  assert.equal(openState(hours.hours, new Date("2027-01-01T14:00:00+09:00")).open, null);
  assert.equal(openState(hours.hours, new Date("2027-01-02T21:00:00+09:00")).closesAt, "21:50");
  assert.doesNotMatch(s.hours, /20:30/);
});

test("매장 안내와 주문 수령 안내를 출처 탭에 한 번씩 제공한다",()=>{
  assert.equal(new Set(shopReferences.map(item=>item.url)).size,4);
  for(const name of ["경스바이크","드림디포오산점","에덴바이크"]) {
    const shop=nearbyShops.find(item=>item.title===name);
    assert.equal(shopReferences.filter(ref=>ref.url===shop.url&&ref.checked_at===shop.checked_at).length,1);
  }
  assert.ok(shopReferences.some(ref=>ref.url==="https://www.giant-bicycles.com/kr/clickcollect"));
});

test("공공데이터 카탈로그는 출처 화면에서만 안내하고 원파일과 API 요청은 배제한다",async()=>{
  const { publicHref,sourceHref }=await import("../src/lib/incoming.ts");
  const official=read("data/places.json").items.find(item=>item.id==="pl-025").kid_friendly_url;
  assert.equal(sourceHref(official),official);
  assert.equal(publicHref(official),null);
  assert.equal(sourceHref(official+"?download=1"),null);
  assert.equal(sourceHref(official.replace("www.data.go.kr","example.com")),null);
  assert.equal(sourceHref("https://open.neis.go.kr/hub/SchoolSchedule"),null);
});
