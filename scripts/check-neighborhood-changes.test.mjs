import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const read = (file) => JSON.parse(readFileSync(new URL("../data/" + file, import.meta.url), "utf8"));
const changes = read("changes.json");
const life = read("osan_life.json");
const roads = life.constructions_and_closures;
const shops = life.recent_business_changes;

test("개발사업과 도로는 중복 없이 공식 근거, 영향, 목표 일정을 구분한다", () => {
  const projects = [...changes.items, ...roads];
  assert.equal(changes.items.length, changes.count);
  assert.equal(roads.length, life.summary_counts.constructions_and_closures);
  assert.equal(new Set(projects.map(r => r.id)).size, projects.length);
  assert.equal(projects.filter(r => /경부선.*횡단도로/.test(r.what || r.title)).length, 1);
  assert.ok(!projects.some(r => r.id === "chg-005"));
  assert.match(roads.find(r => r.id === "life-road-005").status, /200m/);
  for (const p of projects) {
    assert.match(new URL(p.url).hostname, /(?:\.go\.kr|\.osancouncil\.go\.kr)$/);
    assert.ok(p.impact && p.status);
    assert.doesNotMatch(JSON.stringify(p), /적혀 있음|기사가 전함|보도:/);
    assert.equal(Boolean(p.public_comment_deadline), Boolean(p.how_to_comment));
  }
});

test("담배소매인 지정 신청 공고를 매장 폐업으로 집계하지 않는다", () => {
  for (const id of ["life-biz-001", "life-biz-002"]) {
    const row = shops.find(r => r.id === id);
    assert.equal(row.change, "담배소매인 폐업 신고");
    assert.match(row.title, /지정 신청/);
    assert.match(row.status, /편의점 영업 종료를 뜻하지 않아요/);
    assert.equal(row.deadline_at, row.deadline + "T18:00:00+09:00");
    assert.ok(Date.parse(row.deadline_at) > Date.parse(row.date));
  }
});

test("음식점 허가일과 개업일을 구분하고 같은 주소의 두 기록을 보존한다", () => {
  const restaurants = shops.filter(r => new URL(r.url).hostname === "file.localdata.go.kr");
  assert.ok(restaurants.length);
  for (const r of restaurants) {
    assert.ok(["일반음식점 인허가", "폐업"].includes(r.change));
    assert.ok(r.date <= r.reference_date && r.reference_date <= r.checked_at);
    assert.doesNotMatch(r.title, /개업/);
  }
  const sameBuilding = restaurants.filter(r => r.address.includes("오산천로 272,"));
  assert.deepEqual(new Set(sameBuilding.map(r => r.change)), new Set(["일반음식점 인허가", "폐업"]));
  assert.equal(new Set(sameBuilding.map(r => [r.lat, r.lon].join())).size, 1);
});

test("지도 좌표는 위경도 쌍과 주소 근거를 함께 보존한다", () => {
  assert.equal(shops.length, life.summary_counts.recent_business_changes);
  const facilities = read("facilities.geojson").features;
  const road = s => s?.split(/[,(]/)[0].replace(/^경기도 오산시 /, "").trim();
  for (const row of shops) {
    if (row.lat === null && row.lon === null) continue;
    assert.ok(row.lat > 37.1 && row.lat < 37.23 && row.lon > 126.98 && row.lon < 127.15);
    assert.equal(row.coord_precision, "도로명주소 건물 대표점");
    if (row.coord_source === "data/facilities.geojson") {
      assert.ok(facilities.some(({ properties: p, geometry: g }) =>
        p.cs === "exact_road_match" && road(p.addr) === road(row.address) &&
        g.coordinates[0] === row.lon && g.coordinates[1] === row.lat), row.id);
    } else {
      assert.equal(new URL(row.coord_source).protocol, "https:");
    }
  }
});

test("준공 목표와 보상 협의·굴착·실제 민원 이전 및 단수는 구분한다", () => {
  const plans = [
    ["daewon2-land", "원동 624-5", /토지보상 협의를 2027년 1월/, "2027-01-31"],
    ["sinjang2-hall", "수청동 621-1", /2027년 2월/, "2027-02-28"],
    ["naesammi-drains", "내삼미동 124-3", /2027년 3월 초.*2028년 8월/, "2027-02-28"],
    ["namchon-drains", "남촌마을", /2028년 3월/, "2027-03-31"],
    ["segyo-fire-road", "세교동 마을회관", /2027년 준공/, "2027-03-31"],
    ["busan-reservoir", "부산동 산5", /2027년 착공.*2029년 준공/, "2027-03-31"],
  ];
  for (const [id, location, timing, until] of plans) {
    const row = changes.items.find(r => r.id === "chg-" + id);
    assert.ok(row.address.includes(location));
    assert.match(row.status, timing);
    assert.equal(row.visible_until, until);
    assert.equal(row.checked_at, "2026-12-31");
    assert.equal(row.public_comment_deadline, null);
    assert.equal(row.lat, null);
    assert.equal(row.lon, null);
    assert.match(row.url, /minutes\/\d+\.do$/);
    assert.doesNotMatch(row.status, /통제|단수|이전 확정/);
  }
  const yangsan = roads.find(r => r.id === "life-road-004");
  assert.match(yangsan.url, /4108\.do$/);
  assert.equal(yangsan.period, "2027년 6월 완공 목표");
  assert.equal(yangsan.visible_until, "2027-06-30");
  assert.ok(roads.every(r => r.visible_until && r.visible_until >= r.checked_at));
});

test("죽미 X-게임장 예산안은 다목적체육관 휴관과 구분하고 공원 연락처만 연결한다", () => {
  const venues = JSON.parse(readFileSync(new URL("../src/lib/map/municipal-culture.json", import.meta.url),"utf8"));
  const park = venues.find(row => row.name === "죽미체육공원");
  const rows = changes.items.filter(row => row.what.includes(park.name));
  assert.equal(rows.length,1);
  const [row] = rows;
  assert.equal(row.id,"chg-jukmi-x-games");
  assert.equal(row.dong,"신장1동");
  assert.equal(row.place,park.name+" X-게임장");
  assert.ok(row.address.startsWith(park.address));
  assert.equal(row.extra_url,park.homepage);
  assert.ok(row.contact.includes(park.phone));
  assert.match(row.url,/minutes\/4121\.do$/);
  assert.match(row.status,/2027년 예산안.*1억 2,200만 원/);
  assert.match(row.impact,/공사 날짜와 이용 제한 기간.*나와 있지 않아요/);
  assert.doesNotMatch(row.status + row.impact,/휴관|재개관|다목적체육관|착공일/);
  assert.deepEqual([row.lat,row.lon,row.public_comment_deadline],[null,null,null]);
  assert.equal(row.visible_until,"2027-03-31");
  assert.equal(row.checked_at,"2026-12-31");
});
