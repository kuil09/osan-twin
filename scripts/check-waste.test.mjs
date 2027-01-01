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
    if (id === "./service-day") return next("./service-day.ts",context);
    if (id === "./korean-holidays.json") return { ...next(id,context), importAttributes: { type: "json" } };
    if (id === "@/lib/waste") return next(new URL("../src/lib/waste.ts", import.meta.url).href, context);
    return next(id, context);
  },
  load(url, context, next) {
    if (url.endsWith("/WasteGuide.module.css")) {
      return { format: "module", shortCircuit: true, source: "export default {};" };
    }
    if (!url.endsWith("/WasteGuide.tsx") && !url.endsWith("/waste.ts") && !url.endsWith("/service-day.ts")) return next(url, context);
    const { outputText } = ts.transpileModule(read(url), {
      fileName: url, compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.ReactJSX },
    });
    return { format: "module", shortCircuit: true, source: outputText };
  },
});
const { bagPrices, bagPriceReferenceDate, stickerValues, collectors, wasteContacts, wasteCheckedAt, wastePhones, wasteSources, wasteSchedule, wasteReferenceDate, regularWindows } =
  await import("../src/lib/waste.ts");
const [common, ...routes] = JSON.parse(read("../data/osan_life.json")).waste_rules;

test("봉투·마대 전 규격 가격과 스티커 권종이 보관 자료와 일치한다", () => {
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

test("마대 1,500원은 20L에만 표시하고 일반 30L·스티커와 구분한다", () => {
  assert.equal(bagPrices.일반용_분홍색["30L"], 720);
  assert.deepEqual(bagPrices.소량폐기물마대_동행정복지센터판매, { "20L": 1500, "50L": 2000 });
  assert.deepEqual(stickerValues, [1000, 2000, 5000, 10000]);
  assert.equal(common.bag_price_standard.url, wasteSources.bagPrices);
  assert.equal(common.bag_price_standard.reference_date, bagPriceReferenceDate);
  assert.equal(bagPriceReferenceDate, "2026-08-25");
  const html = guide();
  assert.ok(html.includes(wasteSources.bagPrices) && html.includes(bagPriceReferenceDate));
  assert.match(html, /20L<\/th><td>480<\/td><td>480<\/td><td>880<\/td><td>1,500<\/td>/);
  assert.match(html, /30L<\/th><td>720<\/td><td>—<\/td><td>—<\/td><td>—<\/td>/);
});

test("동별 배출 시각을 임의로 만들지 않고 주택 유형과 품목별 처리 방법을 구분한다", () => {
  const html = guide("경기도 오산시 지곶동 1");
  assert.match(html, /공동주택.*단지별.*일몰 후.*가로수·전신주.*수거일/s);
  assert.match(html, /단독주택.*음식물 전용봉투.*아파트 RFID.*봉투 없이 음식물만/s);
  assert.match(html, /종류별로 투명봉투.*끈.*종이팩.*페트병/s);
  assert.match(html, /스티커.*예약번호.*신청 장소.*중소형 폐가전 5개 이상/s);
  assert.ok(html.includes(regularWindows) && common.disposal_time.includes(regularWindows));
  assert.doesNotMatch(html + common.disposal_time, /매일|배출 금지/);
  assert.ok(html.includes(wasteReferenceDate) && html.includes(wasteSources.standard));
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

test("오산시 전역 문전 배출 표준 행과 배출 시간 출처를 보존한다", () => {
  const row = common.doorstep;
  assert.equal(row.record_id,"202040000000400001");
  assert.equal(row.url,wasteSources.standard);
  assert.equal(row.file_url,wasteSources.regionalFile);
  assert.equal(row.reference_date,wasteReferenceDate);
  assert.equal(row.checked_at,wasteCheckedAt);
  assert.deepEqual(row.types,["생활쓰레기","음식물쓰레기","재활용품"]);
  assert.equal(row.start_days.join("+"), "일+월+화+수+목+금");
  assert.equal(row.start, "20:00");
  assert.equal(row.end_next_day, "05:00");
  assert.deepEqual(row.no_collection,["설날","추석"]);
  assert.equal(wastePhones.schedule,"031-8036-6715");
});

const kst = clock => new Date(clock + "+09:00");
test("금요일 밤부터 토요일 새벽은 유효하며 토요일 밤과 일요일 새벽은 일요일 저녁으로 안내한다", () => {
  for (const [clock, next, active, label] of [
    ["2027-01-01T19:59:59", "2027-01-01T20:00", false, "오늘 20:00"],
    ["2027-01-01T20:00", "2027-01-02T00:00", true, "오늘 20:00"],
    ["2027-01-02T00:00", "2027-01-02T05:00", true, "오늘 새벽 05:00"],
    ["2027-01-02T04:59:59", "2027-01-02T05:00", true, "오늘 새벽 05:00"],
    ["2027-01-02T05:00", "2027-01-02T20:00", false, "일요일 20:00"],
    ["2027-01-02T20:00", "2027-01-03T00:00", false, "일요일 20:00"],
    ["2027-01-03T01:00", "2027-01-03T05:00", false, "오늘 20:00"],
    ["2027-01-03T20:00", "2027-01-04T00:00", true, "오늘 20:00"],
  ]) {
    const result = wasteSchedule(kst(clock));
    assert.equal(result.refreshAt, kst(next).getTime(), clock);
    assert.equal(result.prefix.includes("지금"),active,clock);
    assert.ok(result.label.includes(label), clock);
    assert.equal(result.notice,"",clock);
  }
});

test("설·추석 당일 미수거는 전날 밤부터 알리되 배출 금지나 임시 변경을 추정하지 않는다", () => {
  for (const clock of ["2027-02-06T21:00","2027-02-07T20:00","2027-09-14T21:00","2027-09-15T03:00","2027-09-15T20:00","2027-09-16T03:00"]) {
    const result = wasteSchedule(kst(clock));
    assert.match(result.notice, /(설날|추석)은 수거하지 않아요/);
    assert.doesNotMatch(result.notice,/금지/);
    assert.equal(result.prefix,"평소 배출 시간");
  }
  assert.equal(wasteSchedule(kst("2027-02-09T21:00")).notice,"");
  assert.equal(wasteSchedule(kst("2027-09-16T05:00")).notice,"");
});

test("자료 기준일 전과 명절 달력 범위 밖은 평소 시간만 안내한다", () => {
  for (const t of ["2026-11-26T20:00","2099-07-01T21:00"]) {
    assert.equal(wasteSchedule(kst(t)).prefix, "평소 배출 시간");
  }
});
