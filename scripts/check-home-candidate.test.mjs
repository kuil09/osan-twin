// node --experimental-strip-types --test scripts/check-home-candidate.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (!context.parentURL?.startsWith(src.href)) return next(specifier, context);
    if (specifier === "@/lib/nearby") {
      // Echo the validated arguments without refreshing any live sources.
      return { url: "data:text/javascript,export async function nearbyAround(...args){return args}", shortCircuit: true };
    }
    if (specifier === "@/lib/live/local-refresh") return {url:"data:text/javascript,export function kickLocalRefresh(){};export async function prepareLocalNotices(){}",shortCircuit:true};
    if (specifier === "next/server") return {url:"data:text/javascript,export const NextResponse=Response;export function after(){}",shortCircuit:true};
    if (!specifier.startsWith("@/") && !specifier.startsWith(".")) return next(specifier, context);
    const url = specifier.startsWith("@/") ? new URL(specifier.slice(2), src) : new URL(specifier, context.parentURL);
    if (url.pathname.endsWith(".json")) return { url: url.href, importAttributes: { type: "json" }, shortCircuit: true };
    return next(url.href + ".ts", context);
  },
});

const { homeCandidate } = await import("../src/lib/home-candidate.ts");
const { civicPlaces } = await import("../src/lib/map/civic-places.ts");
const { GET } = await import("../src/app/api/nearby/route.ts");
const data = name => JSON.parse(readFileSync(new URL("../data/" + name + ".json", import.meta.url), "utf8"));
const apartments = data("apt_profiles").complexes.map(a => ({ ...a, dong: a.haengjeong_dong }));

test("8개 행정복지센터 위치를 각 동의 실제 경계에서 판정한다", () => {
  // A polygon centroid can lie outside a concave district (대원2동).
  const centers = civicPlaces.filter(([kind]) => kind === "community_center");
  assert.equal(centers.length, 8);
  for (const [, name, , lon, lat] of centers) {
    const candidate = homeCandidate({ lat, lon }, []);
    assert.equal(candidate.inside, true);
    assert.equal(candidate.dong, name.split(" ")[0]);
  }
});

test("단지와 먼 지점에는 기본 단지명이나 주소를 부여하지 않는다", () => {
  for (const [lat, lon, dong] of [
    [37.14547, 127.06671, "대원1동"], [37.159032, 127.062298, "남촌동"], [37.1828, 127.019, "세마동"],
  ]) {
    const candidate = homeCandidate({ lat, lon }, apartments);
    assert.equal(candidate.dong, dong);
    assert.equal(candidate.name, "선택한 위치");
    assert.equal(candidate.address, "경기도 오산시");
    assert.equal(candidate.clinic, undefined);
  }
});

test("가까운 단지는 이름만 참고하고 좌표와 동은 지도 기준을 유지한다", () => {
  for (const apt of apartments) {
    if (apt.lat == null || apt.lon == null) continue;
    const saved = homeCandidate(apt, apartments);
    assert.equal(saved.name, apt.name);
    assert.equal(saved.address, apt.address);
    assert.ok(saved.inside);
  }
  const apt = { ...apartments[0], dong: "틀린 동", clinic: 245 };
  const pin = { lon: apt.lon, lat: apt.lat + .0001 };
  const near = homeCandidate(pin, [apt]);
  assert.equal(near.name, apt.name);
  assert.equal(near.dong, "신장2동");
  assert.equal(near.clinic, 245);
  assert.equal(near.lat, pin.lat);
  const farther = homeCandidate({ lon: apt.lon, lat: apt.lat + .0003 }, [apt]);
  assert.equal(farther.name, "선택한 위치");
  assert.equal(farther.clinic, undefined);
});

test("시 경계 밖과 잘못된 좌표는 등록 후보에서 제외한다", () => {
  for (const [lat, lon] of [[37.21027, 127.095767], [37.5665, 126.978], [NaN, 127], [37, Infinity]]) {
    const candidate = homeCandidate({ lat, lon }, apartments);
    assert.equal(candidate.inside, false);
    assert.equal(candidate.dong, "");
    assert.equal(candidate.address, "");
  }
});

test("주변 API는 빈 값·중복·범위 오류를 거르고 오래된 동 정보를 교정한다", async () => {
  const get = query => GET(new Request("https://example.test/api/nearby?" + query));
  for (const query of [
    "", "lat=37.15", "lon=127.07", "lat=&lon=", "lat=%20&lon=127.07", "lat=NaN&lon=127.07",
    "lat=37.15&lon=Infinity", "lat=91&lon=127", "lat=37&lon=181", "lat=37.21027&lon=127.095767",
    "lat=37.14547&lon=127.06671&lon=127.08", "lat=37.14547&lon=0x7f",
  ]) assert.equal((await get(query)).status, 400, query);
  const res = await get("lat=37.14547&lon=127.06671&dong=중앙동");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), [37.14547, 127.06671, 900, "대원1동", 2000]);
});
