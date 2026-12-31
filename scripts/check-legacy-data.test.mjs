// node --experimental-strip-types --test scripts/check-legacy-data.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const root = new URL("../", import.meta.url);
const json = path => JSON.parse(readFileSync(new URL(path, root), "utf8"));
registerHooks({
  resolve(id, ctx, next) {
    if (id === "next/server") return {url:"data:text/javascript,export const NextResponse=Response",shortCircuit:true};
    if (!ctx.parentURL?.startsWith(root.href+"src/") || !/^(?:@\/|\.)/.test(id)) return next(id,ctx);
    const url = id.startsWith("@/") ? new URL("src/"+id.slice(2), root) : new URL(id, ctx.parentURL);
    if (url.pathname.endsWith(".json")) return {url:url.href, shortCircuit:true, importAttributes:{type:"json"}};
    return next(url.href+".ts",ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const source = ts.transpileModule(readFileSync(new URL(url),"utf8"), {
      compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX},
    }).outputText;
    return {format:"module", source, shortCircuit:true};
  },
});
const { neighborhoodPoints } = await import("../src/lib/map/neighborhood-points.ts");
const { GET } = await import("../src/app/api/neighborhood/route.ts");
const { NeighborhoodRow,ServiceDirectory } = await import("../src/components/Neighborhood.tsx");
const { features } = json("data/facilities.geojson");
const events = json("data/events.json");
const childcare = features.filter(f=>f.properties.t==="childcare");

test("2020년 조사 시설은 길찾기에서 제외하고 공시 어린이집은 단지 대표점까지 모두 포함한다",()=>{
  const rows=neighborhoodPoints(features,events);
  const dated=features.filter(f=>f.properties.reference_date?.startsWith("2020-"));
  assert.ok(dated.length);
  assert.equal(rows.filter(f=>f.properties.reference_date?.startsWith("2020-")).length,0);
  const entries=rows.filter(f=>f.properties.t==="childcare");
  assert.equal(entries.length,186);
  assert.equal(entries.length,childcare.length);
  assert.equal(entries.filter(f=>f.properties.representative==="아파트 단지 대표점").length,2);
  assert.ok(entries.every(f=>f.properties.reference_date==="2026-11-30" && f.properties.source_id==="childcare_84"));
  const example=childcare.find(f=>f.properties.prec==="complex_center");
  const invalid={...example,properties:{...example.properties,cs:"unknown"}};
  assert.ok(!neighborhoodPoints([invalid],events).some(f=>f.properties.t==="childcare"));
  const guide=renderToStaticMarkup(createElement(ServiceDirectory,{category:"childcare"}));
  assert.match(guide,/info\.childcare\.go\.kr.*교육부.*2026년 11월 30일/);
});

test("두 단지의 공식 도로명과 대표점 좌표, API 및 길찾기 안내가 일치한다",async()=>{
  const complexes=json("data/apt_profiles.json").complexes;
  for (const name of ["다솜어린이집","파라곤햇살어린이집"]) {
    const f=childcare.find(x=>x.properties.n===name);
    const [lon,lat]=f.geometry.coordinates;
    const apt=complexes.find(c=>c.lon===lon&&c.lat===lat);
    assert.ok(f.properties.addr.startsWith("경기도 오산시 "+apt.address+" "));
    const response=await GET(new Request("https://example.org/api/neighborhood?lat="+lat+"&lon="+lon));
    const item=(await response.json()).groups.find(g=>g.key==="childcare").items.find(r=>r.name===name);
    assert.equal(item.distance,0);
    assert.equal(item.representative,"아파트 단지 대표점");
    const html=renderToStaticMarkup(createElement(NeighborhoodRow,{item}));
    assert.match(html,/단지까지 0m.*아파트 단지 대표점 기준.*2026-11-30.*단지 대표점 길찾기/);
    assert.ok(html.includes(encodeURIComponent(name+" 인근 단지 대표점")));
  }
});

test("NEIS 학사일정 10건에 해당하는 9개 학교의 일정 링크는 각각 같은 학교 도메인이다",async()=>{
  const {loadNeighborhood}=await import("../src/lib/local-data.ts");
  const visible=(await loadNeighborhood("2026-12-31")).events.filter(e=>e.category.includes("학사일정"));
  const links=json("src/lib/map/civic-links.json");
  const rows=json("data/local_events.json").items.filter(r=>r.category.includes("학사일정"));
  const names=new Set(rows.map(r=>r.place.split(" (")[0]));
  assert.equal(rows.length,10);
  assert.equal(visible.length,rows.length);
  assert.equal(names.size,9);
  for (const name of names) {
    const entry=links.find(x=>x.name===name);
    const schedule=new URL(entry.schedule);
    assert.equal(schedule.origin,new URL(entry.url).origin);
    assert.match(schedule.pathname,/\/ps\/schdul\/selectSchdulMainList\.do$/);
    assert.match(schedule.search,/^\?mi=\d+$/);
    assert.ok(visible.some(e=>e.place.startsWith(name+" (") && e.extra_url===entry.schedule));
  }
});
