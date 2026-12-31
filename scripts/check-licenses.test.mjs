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
  assert.equal(new Set(files).size, 6);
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
