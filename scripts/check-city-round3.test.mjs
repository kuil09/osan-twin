// node --experimental-strip-types --test scripts/check-city-round3.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

registerHooks({
  resolve(id, ctx, next) {
    if (id === "next/image") return { url:"data:text/javascript,export default ()=>null",shortCircuit:true };
    if (id === "next/server") return { url: "data:text/javascript,export const NextResponse=Response", shortCircuit: true };
    if (id === "./useMediaDialog") return next(id + ".ts", ctx);
    if (["./FamilyVisit","./CityHallGuide","./OsanRentals","./SharePlace"].includes(id)) return next(id + ".tsx", ctx);
    if (id.endsWith(".module.css")) return {url:"data:text/javascript,export default {}",shortCircuit:true};
    if (id.endsWith(".css")) return { url: "data:text/javascript,", shortCircuit: true };
    if (id.startsWith("@/")) id = new URL("../src/" + id.slice(2) + (id.endsWith(".json") ? "" : ".ts"), import.meta.url).href;
    if (id.endsWith(".json")) return { ...next(id, ctx), importAttributes: { type: "json" } };
    if (id === "./parks") return next("./parks.ts", ctx);
    if (["./WorkGuide", "./MobilityGuide", "./CameraPanel", "./CameraPlayer"].includes(id)) return next(id + ".tsx", ctx);
    if (id === "../format") return next(id + ".ts", ctx);
    return next(id, ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const source = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    return { format: "module", source, shortCircuit: true };
  },
});
const { GET } = await import("../src/app/api/neighborhood/route.ts");
const { neighborhoodPoints } = await import("../src/lib/map/neighborhood-points.ts");
const { parks, peacePark } = await import("../src/lib/map/parks.ts");
const { civicPlaces } = await import("../src/lib/map/civic-places.ts");
const { Traffic } = await import("../src/components/TrafficControls.tsx");
const { FacilityDetails } = await import("../src/components/FacilityDetails.tsx");
const { NeighborhoodRow } = await import("../src/components/Neighborhood.tsx");
const view = (component, props) => renderToStaticMarkup(createElement(component, props));
async function query(lat, lon) {
  const response = await GET(new Request("https://example.org/api/neighborhood?lat=" + lat + "&lon=" + lon));
  assert.equal(response.status, 200);
  assert.match(response.headers.get("cache-control"), /no-store/);
  return Object.fromEntries((await response.json()).groups.map(g => [g.key, g.items]));
}

test("#36 청사 대표점에서 두 시설이 첫 번째이며 거리와 길찾기가 같은 좌표를 쓴다", async () => {
  const [, , , lon, lat] = civicPlaces.find(c => c[1] === "남촌동 행정복지센터");
  const nearby = await query(lat, lon);
  for (const [category, name, note] of [
    ["library", "오산시 청학도서관", /B동/],
    ["indoor_playground", "오산시 가족센터 실내놀이시설", /이용 조건/],
  ]) {
    const item = nearby[category][0];
    assert.equal(item.name, name);
    assert.equal(item.distance, 0);
    assert.equal(item.representative, "남촌동복합청사 대표점");
    const html = view(NeighborhoodRow, { item });
    assert.ok(html.includes("https://map.kakao.com/link/to/" + encodeURIComponent(name) + "," + lat + "," + lon));
    assert.match(html, /대표점 기준 · 출입구와 다를 수 있어요/);
    assert.match(html, note);
  }
  const previous = await query(37.15229, 127.0423);
  assert.ok(!previous.library.some(l => l.name.includes("청학") && l.distance < 2000));
});

test("#36 지도 도서관과 대형공원 전체 좌표·중복 대조, 다른 주소나 원본을 바꾸지 않음", () => {
  const events = JSON.parse(readFileSync("data/events.json"));
  const { features } = JSON.parse(readFileSync("data/facilities.geojson"));
  const raw = features.filter(f => ["library","urban_park"].includes(f.properties.t));
  const before = structuredClone(raw);
  const other = structuredClone(raw.find(f => f.properties.n === "오산시 청학도서관"));
  other.properties.addr = "다른 주소";
  const points = neighborhoodPoints([...raw, ...raw, other], events);
  assert.deepEqual(raw, before);
  assert.ok(points.some(f => f.properties.addr === other.properties.addr && f.geometry.coordinates[0] === other.geometry.coordinates[0]));
  const small = JSON.parse(readFileSync("src/lib/map/municipal-libraries.json")).filter(l => l.lat);
  for (const site of [...parks, peacePark, ...events.verified_services.libraries, ...small]) {
    const matches = points.filter(f => f.properties.n === site.name && f.properties.addr !== other.properties.addr);
    assert.equal(matches.length, 1, site.name);
    assert.deepEqual(matches[0].geometry.coordinates, [site.lon, site.lat], site.name);
    assert.ok(matches[0].properties.representative, site.name);
  }
});

test("#39 도로 데이터가 없어도 교통과 운동장 양쪽에서 별도로 전화 접수 가능", () => {
  const traffic = view(Traffic, { feed: null });
  const stadium = view(FacilityDetails, {name: "오산종합운동장"});
  assert.match(stadium, /031-371-1880/);
  for (const html of [traffic, stadium]) {
    assert.match(html, /7번 출입구.*21호/);
    assert.match(html, /평일 09:00~18:00/);
    assert.match(html, /주말·공휴일 08:00~19:00/);
    assert.match(html, /광역.*24시간/);
    for (const number of ["1666-0420","031-378-7816"]) assert.equal(html.split('href="tel:' + number + '"').length, 2);
    for (const id of ["222","225"]) assert.ok(html.includes("https://www.osuc.or.kr/cms/content/view/" + id));
    assert.ok(html.includes("https://ggsts.gg.go.kr/"));
    assert.ok(html.includes("2026-12-31"));
  }
  assert.doesNotMatch(view(Traffic, { cameras: true, feed: null }), /1666-0420/);
});

test("#15 오래된 3종 목록을 배제하고 검증한 건물과 공식 조회를 연결한다", async () => {
  const { verifiedServices } = await import("../src/lib/map/service-facilities.ts");
  const { ServiceDirectory } = await import("../src/components/Neighborhood.tsx");
  const { libraries } = JSON.parse(readFileSync(new URL("../data/events.json", import.meta.url))).verified_services;
  const points = verifiedServices(libraries);
  assert.equal(points.filter(f => f.properties.t === "public_toilet").length, 4);
  assert.equal(points.filter(f => f.properties.t === "ev_charger").length, 7);
  assert.equal(verifiedServices(libraries.map(l => ({...l,address:"다른 곳"}))).length, 10);
  const nearby = await query(37.15494,127.06437);
  assert.deepEqual(nearby.heat_shelter, []);
  assert.equal(nearby.public_toilet.length, 4);
  assert.equal(nearby.ev_charger.length, 5);
  for (const item of [...nearby.public_toilet,...nearby.ev_charger]) {
    assert.equal(item.representative, "시설 대표점");
    assert.ok(item.note);
    assert.doesNotMatch(item.address, /청학로 65/);
    assert.ok(points.some(p => p.properties.n === item.name && p.geometry.coordinates.join() === [item.lon,item.lat].join()));
  }
  assert.match(view(ServiceDirectory,{category:"heat_shelter"}),/safekorea\.go\.kr.*2020년/s);
  assert.match(view(ServiceDirectory,{category:"public_toilet"}),/water\.gg\.go\.kr/);
  assert.match(view(ServiceDirectory,{category:"ev_charger"}),/ev\.or\.kr/);
});
