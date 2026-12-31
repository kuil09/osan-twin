import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import { registerHooks } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
registerHooks({
  resolve(id, context, next) {
    if (id === "@/lib/waste") return next(new URL("../src/lib/waste.ts", import.meta.url).href, context);
    return next(id, context);
  },
  load(url, context, next) {
    if (url.endsWith("/WasteGuide.module.css")) {
      return { format: "module", shortCircuit: true, source: "export default {};" };
    }
    if (!url.endsWith("/WasteGuide.tsx") && !url.endsWith("/waste.ts")) return next(url, context);
    const { outputText } = ts.transpileModule(read(url), {
      fileName: url, compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    });
    return { format: "module", shortCircuit: true, source: outputText };
  },
});
const { bagPrices, stickerValues, collectors, wasteContacts, wasteCheckedAt, wastePhones, wasteSources } =
  await import("../src/lib/waste.ts");
const [common, ...routes] = JSON.parse(read("../data/osan_life.json")).waste_rules;

test("봉투·마대 전 규격 가격과 스티커 권종이 시청 자료와 일치한다", () => {
  assert.deepEqual({
    ...bagPrices,
    대형폐기물스티커: stickerValues.map(value => value.toLocaleString("ko-KR") + "원").join(" / ") + "권",
  }, common.bag_prices_krw);
  assert.equal(wasteCheckedAt, common.checked_at);
  assert.equal(wasteSources.disposal, common.url);
  assert.ok(Object.values(wasteSources).every(url => new URL(url).protocol === "https:"));
});

test("법정동 24곳의 업체·전화번호를 보존하고 해당 업체만 맨 앞으로 옮긴다", () => {
  assert.equal(collectors.length, 5);
  assert.equal(new Set(collectors.flatMap(c => c.areas)).size, 24);
  assert.deepEqual(collectors, routes.map(row => ({
    name: row.collector, phone: row.contact, areas: row.area.split("·"),
  })));
  for (const [index, company] of collectors.entries()) {
    for (const area of company.areas) {
      for (const address of ["경기도 오산시 " + area + " 22-4", "오산로 1(" + area + ", 아파트)", "경기 오산시 은여울로43번길 16 (" + area + ")"]) {
        const { dong, companies } = wasteContacts(address);
        assert.equal(dong, area);
        assert.deepEqual(companies, [company, ...collectors.filter((_, j) => index !== j)]);
      }
    }
  }
});

test("대우(1,2차)처럼 건물번호가 여럿이면 공통 법정동으로 수거업체를 안내한다", () => {
  const { complexes } = JSON.parse(read("../data/apt_profiles.json"));
  const daewoo = complexes.find(item => item.name === "대우(1,2차)");
  assert.ok(daewoo);
  for (const address of [daewoo.address, "경기도 오산시 청학로173번길 9-1,12, 14-2 (수청동, 아파트)"]) {
    const { dong, companies } = wasteContacts(address);
    assert.equal(dong, "수청동");
    assert.equal(companies[0].name, "대성에코(주)");
    assert.equal(new Set(companies).size, 5);
  }
  for (const address of ["청학로173번길 9, 12", "청학로173번길 9, 아파트 (수청동)", "청학로173번길 9, 12 (수청동, 원동)"]) {
    assert.deepEqual(wasteContacts(address), { dong: undefined, companies: collectors });
  }
});

test("행정동·불명확한 도로명·동명 충돌·다른 시는 우선순위를 부여하지 않는다", () => {
  for (const address of [undefined, "", "오산시", "대원1동", "중앙동", "오산시 서동로 60", "오산시 원동초등학교", "수원시 원동 45", "오산시 원동 3 (세교동)"]) {
    assert.deepEqual(wasteContacts(address), { dong: undefined, companies: collectors });
  }
});

test("오산시 유형별 안내와 문의처는 원자료를 보존하고 수거 권역과 대형폐기물 자료를 구분한다", () => {
  for (const [key, url] of Object.entries(common.guide_urls)) assert.equal(wasteSources[key], url);
  assert.deepEqual(wastePhones, common.guide_phones);
  assert.ok(routes.every(row => row.url === wasteSources.collectors));
  assert.match(wasteSources.collectors, /mId=0601050000$/);
  assert.match(wasteSources.bulkyCollectors, /15097809/);
  assert.match(common.disposal_time, /일몰 후.*전용봉투.*RFID.*봉투 없이.*투명봉투.*예약번호/s);
});

const { WasteGuide } = await import("../src/components/WasteGuide.tsx");
const guide = address => renderToStaticMarkup(createElement(WasteGuide, { address }));

test("동별 배출 시각을 임의로 만들지 않고 주택 유형과 품목별 처리 방법을 구분한다", () => {
  const html = guide("경기도 오산시 지곶동 1");
  assert.match(html, /일몰 후.*수거일.*가로수·전신주.*공동주택/s);
  assert.match(html, /단독주택.*음식물 전용봉투.*아파트 RFID.*봉투 없이 음식물만/s);
  assert.match(html, /종류별로 투명봉투.*끈.*종이팩.*페트병/s);
  assert.match(html, /스티커.*예약번호.*신청 장소.*중소형 폐가전 5개 이상/s);
  assert.doesNotMatch(html + common.disposal_time, /[월화수목금토일]요일|\d{1,2}:\d{2}|매일/);
  for (const phone of Object.values(wastePhones)) assert.ok(html.includes('href="tel:' + phone.replaceAll("-", "") + '"'));
  for (const key of ["food", "sorting", "bulkyGuide", "collectors", "disposal", "bulky", "appliances"]) {
    assert.ok(html.includes('href="' + wasteSources[key] + '"'), key);
  }
  assert.ok(html.includes(wasteCheckedAt));
});

test("법정동이면 담당 전화가 먼저 나오고 행정동만으로는 배정하지 않는다", () => {
  for (const { areas, phone } of collectors) {
    const html = guide("경기도 오산시 중앙로 1 (" + areas[0] + ")");
    assert.equal(html.match(/tel:([0-9]+)/)?.[1], phone.replaceAll("-", ""));
    for (const area of collectors.flatMap(c => c.areas)) assert.ok(html.includes(area));
  }
  for (const dong of ["중앙동", "남촌동", "대원1동", "대원2동", "신장1동", "신장2동", "세마동", "초평동"]) {
    const html = guide(dong);
    assert.match(html, /주소로 수거업체 찾기/);
    assert.ok(!html.includes(dong + " 수거 문의"));
  }
});
