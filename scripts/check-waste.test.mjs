import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const { outputText } = ts.transpileModule(read("../src/lib/waste.ts"), {
  compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
});
const { bagPrices, stickerValues, collectors, wasteContacts, wasteCheckedAt, wasteSources } =
  await import("data:text/javascript;charset=utf-8," + encodeURIComponent(outputText));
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
