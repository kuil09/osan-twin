// node --experimental-strip-types --test scripts/check-family-visit.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(id, ctx, next) {
    if (id === "next/image") return next("next/image.js", ctx);
    if (id.endsWith(".module.css")) return { url: "data:text/javascript,export default {}", shortCircuit: true };
    if (id.endsWith(".css")) return { url: "data:text/javascript,", shortCircuit: true };
    if (id.endsWith(".json")) return { ...next(id, ctx), importAttributes: { type: "json" } };
    if (ctx.parentURL?.startsWith(src.href) && (id.startsWith(".") || id.startsWith("@/"))) {
      const url = id.startsWith("@/") ? new URL(id.slice(2), src) : new URL(id, ctx.parentURL);
      return next(url.href + (["./FamilyVisit","./CityHallGuide","./OsanRentals","./SharePlace"].includes(id) ? ".tsx" : ".ts"), ctx);
    }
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
const { FacilityDetails } = await import("../src/components/FacilityDetails.tsx");
const { sites } = await import("../src/lib/map/sites.ts");
const { publicModels } = await import("../src/lib/map/public-models.ts");
const { makeProjector } = await import("../src/lib/map/project.ts");
const { neighborhoodPoints } = await import("../src/lib/map/neighborhood-points.ts");
const show = name => renderToStaticMarkup(createElement(FacilityDetails, {name}));
const dream = "오산아이드림센터", village = "오산미니어처빌리지";
const read = name => JSON.parse(readFileSync(new URL("../data/"+name,import.meta.url)));

test("두 시설의 요금·대상·실제 예약 창구와 월별 예외를 구분", t => {
  t.mock.timers.enable({ apis:["Date"], now:Date.parse("2026-12-31T10:00:00+09:00") });
  const a = show(dream), b = show(village);
  for (const s of ["18개월", "25개월", "초등 2학년", "19세 이상", "오산시 아동 7,000원", "15일 오전 9시",
    "6~8일", "2부제", "reserv.tfunkorea.co.kr", "sn=453", "031-374-5540"]) assert.ok(a.includes(s), s);
  for (const s of ["36개월", "8,000원", "현장 발권", "넷째 수요일", "마지막 수요일", "17:30", "18:00",
    "idx_num=59", "031-372-8894", "english.osanmv.com"]) assert.ok(b.includes(s), s);
  assert.doesNotMatch(b, /www\.osanmv\.com|전용 예약|15일 오전|tfunkorea|Google/i);
  assert.doesNotMatch(a, /미니어처빌리지/);
  for (const html of [a,b]) assert.match(html,/1일\(신정\), 4일, 11일, 18일, 25일/);
  t.mock.timers.setTime(Date.parse("2027-02-01T00:00:00+09:00"));
  for (const name of [dream,village]) assert.doesNotMatch(show(name),/1일\(신정\)|6~8일|최근 공지/);
  assert.doesNotMatch(show("오산종합운동장"),/가족 방문 준비/);
});

test("주소 대표점·3D 모델·주변 길찾기에 같은 장소를 한 번만 표시", t => {
  const selected = sites.filter(s => [dream,village].includes(s.name));
  assert.equal(selected.length,2);
  const terrain=read("terrain.json");
  const batch=publicModels(terrain,makeProjector(terrain.bounds),selected);
  t.after(() => batch.meshes.forEach(m => {m.geometry.dispose();m.material.dispose();}));
  assert.equal(batch.pins.length,2);
  for (const name of [dream,village]) {
    const site=selected.find(s=>s.name===name);
    assert.equal(site.referenceDate,"2026-12-08");
    assert.equal(site.checkedAt,"2026-12-31");
    assert.ok(batch.siteRecords.find(r=>r.props.id===site.id)?.props.radius>0);
    assert.ok(batch.meshes.some(m=>m.userData.siteIds.includes(site.id)));
  }
  const features=read("facilities.geojson").features.filter(f=>f.properties.t==="indoor_playground");
  const nearby=neighborhoodPoints(features,read("events.json")).filter(f=>f.properties.n.includes("미니어처"));
  assert.equal(nearby.length,1);
  assert.equal(nearby[0].properties.n,village);
  const mini=selected.find(s=>s.name===village);
  assert.deepEqual(nearby[0].geometry.coordinates,[mini.lon,mini.lat]);
});
