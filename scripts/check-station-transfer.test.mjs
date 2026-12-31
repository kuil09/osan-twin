// node --experimental-strip-types --test scripts/check-station-transfer.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(id, context, next) {
    const path = id.startsWith("@/") ? new URL("../src/" + id.slice(2) + ".ts", import.meta.url).href : id;
    return id.endsWith(".json") ? { ...next(path, context), importAttributes: { type: "json" } } : next(path, context);
  },
});
const { transfers, terminal, transferDate } = await import("../src/lib/station-transfer.ts");
const read = name => JSON.parse(readFileSync(new URL("../data/" + name + ".json", import.meta.url), "utf8"));
const routes = read("bus_routes").routes;

test("경기버스정보에서 오산역 2층 시외 승차장을 실제로 지나는 노선만 표시한다", () => {
  const stopName = "오산역환승센터2층(시외)";
  const displayed = transfers.flatMap(row => row.routes);
  assert.deepEqual(displayed.toSorted(), ["8135", "8834", "8834-1", "8848"]);
  for (const service of transfers) {
    for (const number of service.routes) {
      const route = routes.find(r => r.route_no === number);
      const stops = read("bus_shapes/" + route.id).stops;
      const osan = stops.findIndex(s => s.name === stopName);
      assert.ok(osan >= 0);
      assert.equal(osan === 0, service.origin === "오산역");
      assert.ok(stops.slice(osan + 1).some(s => s.name.startsWith(service.destination)));
      if (service.origin === "안성") {
        const t1 = stops.findIndex(s => s.name === "인천공항3층출국장(T1)");
        assert.ok(osan < t1 && t1 < stops.findIndex(s => s.name === "인천공항3층출국장(T2)"));
        assert.equal(stops.slice(osan,t1).some(s => s.name.includes("세마역")), number === "8834-1");
      }
    }
    assert.equal(new Set(service.times).size, service.times.length);
    assert.deepEqual(service.times, service.times.toSorted());
    assert.ok(service.times.every(t => /^([01]\d|2[0-3]):[0-5]\d$/.test(t)));
    assert.ok(service.asOf <= terminal.checkedAt);
    assert.ok(service.phone && new URL(service.url).protocol === "https:");
  }
  assert.equal(new URL(terminal.booking).hostname, "www.bustago.or.kr");
});

test("안성 기점 시각과 김포 첫차·동서울 막차의 서로 다른 자료를 확정 편으로 합치지 않는다", () => {
  const [seoul,gimpo,incheon] = transfers;
  assert.equal(seoul.times.at(-1),"17:00");
  assert.ok(seoul.caution.includes("막차"));
  assert.deepEqual(gimpo.times,["11:00","17:00"]);
  assert.match(gimpo.caution, /05:00.*05:10/);
  assert.equal(incheon.times[0],"05:10");
  assert.equal(incheon.times.at(-1),"20:40");
  assert.ok(!incheon.times.includes("04:20"));
  assert.ok(incheon.sema.every(t => incheon.times.includes(t)));
});

test("예약 안내는 한국 시각의 오늘·내일과 공휴일·주말을 구분한다", () => {
  const before = Date.parse("2026-12-31T14:59:59Z");
  assert.equal(transferDate(before,false).label,"평일");
  assert.equal(transferDate(before,true).date,"2027-01-01");
  assert.equal(transferDate(before+1000,false).label,"신정");
  assert.equal(transferDate(before+1000,true).label,"토요일");
  assert.equal(transferDate(Date.parse("2027-01-03T01:00:00Z"),false).label,"일요일");
});
