import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  boundaryCredit, boundaryTerms, dataNotice, demCredit, demTerms, mapDownloads, odbl, osm,
} from "../src/lib/licenses.ts";

const read = (file) => readFileSync(new URL("../" + file, import.meta.url), "utf8");

test("지도 다운로드는 공개 API의 실제 파일만 가리킨다", () => {
  const allowlist = read("src/lib/data.ts").split("export const DATA_FILES = [")[1].split("] as const")[0];
  const files = mapDownloads.map(([file]) => file);
  assert.equal(new Set(files).size, 7);
  for (const file of files) {
    assert.ok(allowlist.includes(JSON.stringify(file)), file);
    const data = JSON.parse(read("data/" + file));
    const info = dataNotice(file);
    assert.ok(info?.notice && info?.attribution);
    if (file.endsWith(".geojson")) {
      assert.equal(data.type, "FeatureCollection");
      assert.equal(info.license, odbl);
      assert.ok(info.attribution.includes(osm));
    }
  }
  assert.equal(dataNotice("welfare.json"), undefined);
});

test("행정동 경계에는 SGIS와 가공자 지정 고지가 유지된다", () => {
  assert.ok(read("public/licenses/admdongkor.txt").replace(/\s+/g, " ").includes(boundaryCredit));
  const info = dataNotice("dong_stats.json");
  assert.equal(info.license, boundaryTerms);
  assert.equal(info.attribution, boundaryCredit);
  assert.match(info.notice, /경계/);
});

test("지형과 이를 결합한 데이터에는 가공, 권리, 면책 문구가 있다", () => {
  assert.match(demCredit, /^produced using Copernicus WorldDEM-30 © DLR e\.V\..*© Airbus Defence and Space GmbH.*European Union and ESA; all rights reserved$/);
  for (const file of ["terrain.json", "scenario_flood.json", "buildings.geojson"]) {
    const info = dataNotice(file);
    assert.ok(info.attribution.includes(demCredit));
    assert.ok(info.license === demTerms || info.notice.includes(demTerms));
    assert.match(info.notice, /책임을 지지 않습니다/);
  }
});

test("지도 라이브러리와 글꼴의 고지 전문이 제공된다", () => {
  for (const lib of ["three", "claymation"]) {
    assert.equal(read("public/licenses/" + lib + ".txt"), read("node_modules/" + lib + "/LICENSE"));
  }
  const font = read("public/licenses/pretendard.txt");
  assert.match(font, /Reserved Font Name Pretendard/);
  assert.match(font, /SIL OPEN FONT LICENSE Version 1.1/);
  assert.match(font, /DISCLAIMER/);
});

test("시설 지도는 OSM 지점과 대조 좌표에만 ODbL을 명시한다",()=>{
  const file="facilities.geojson", info=dataNotice(file);
  const features=JSON.parse(read("data/"+file)).features.map(f=>f.properties);
  assert.equal(features.filter(p=>p.ds?.startsWith("osm_")).length,25);
  assert.equal(features.filter(p=>p.cs==="matched_osm").length,1);
  assert.equal(info.license,odbl);
  assert.ok(mapDownloads.some(([name])=>name===file));
  for (const field of ["osm_","matched_osm","나머지 시설"]) assert.ok(info.notice.includes(field));
});

test("오산시 공장 명부와 경기도의 위치 자료는 제공기관과 이용 조건을 구분한다", () => {
  const info = dataNotice("facilities.geojson");
  const release = JSON.parse(read("docs/osan-releases.json")).items["15033599"];
  assert.equal(release.license, "type1");
  assert.match(info.attribution, /경기도 오산시 기업체 현황.+2026-06-30/);
  assert.ok(info.attribution.includes("https://www.data.go.kr/data/15033599/fileData.do"));
  assert.ok(info.notice.includes("공공누리 제1유형(https://www.kogl.or.kr/info/licenseType1.do)"));
  const page = read("src/app/sources/page.tsx");
  assert.match(page, /href=\{typeOneTerms\}/);
  assert.match(page, /href=\{osanFactorySource\}/);
  assert.ok(page.includes("15057023/openapi.do"));
});

test("심평원 명부의 파일 출처와 기준일이 병·의원 및 약국 두 유형을 모두 포함한다", () => {
  const info = dataNotice("facilities.geojson");
  const records = JSON.parse(read("data/facilities.geojson")).features.map(f => f.properties)
    .filter(p => p.source_id === "15051059");
  assert.equal(records.length, 370);
  assert.equal(records.filter(p => p.t === "hospital_clinic").length, 267);
  assert.equal(records.filter(p => p.t === "pharmacy").length, 103);
  assert.ok(records.every(p => p.reference_date === "2026-09-30"));
  assert.match(info.attribution, /건강보험심사평가원 전국 병의원 및 약국 현황 2026-09-30/);
  assert.ok(info.attribution.includes("https://www.data.go.kr/data/15051059/fileData.do"));
  assert.match(info.notice, /source_id 15051059.+공공누리 제1유형/);
  assert.match(read("src/app/sources/page.tsx"), /href=\{hiraFacilitySource\}>전국 병의원 및 약국 현황/);
});

test("2020년 충전소의 이력과 제공 조건은 해당 자료가 있는 보관본에만 따라간다", () => {
  const file = "facilities.geojson";
  const records = JSON.parse(read("data/" + file)).features.filter(f => f.properties.source_id === "15013115");
  assert.equal(records.length, 24);
  assert.ok(records.every(f => f.properties.t === "ev_charger" && f.properties.reference_date === "2020-09-22"));
  const archive = dataNotice(file, "archive"), map = dataNotice(file, "map");
  assert.match(archive.attribution, /전국전기차충전소표준데이터.+2020-09-22.+한국환경공단/);
  assert.match(archive.notice, /source_id 15013115.+제3자 권리/);
  assert.doesNotMatch(JSON.stringify(map), /15013115|전기차충전소/);
  assert.match(map.attribution, /15051059/);
  assert.equal(archive.license, map.license);
});

test("침수 참고 자료는 강수량 자료와 지형 조건을 구분한다",()=>{
  const file="scenario_flood.json",info=dataNotice(file);
  const field="top_rainfall_days_openmeteo_2020_2026";
  assert.ok(JSON.parse(read("data/"+file))[field].length>0);
  assert.ok(info.attribution.includes("Open-Meteo") && info.attribution.includes(boundaryTerms));
  assert.ok(info.notice.includes(field));
  assert.equal(info.license,demTerms);
});
