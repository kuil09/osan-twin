import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { findDuplicateTrades, findSourceConflicts } from "./check-apt-trades.mjs";

const trades = {
  sale_count: 27, sale_avg_manwon: 15096,
  jeonse_count: 17, jeonse_avg_manwon: 9376, wolse_count: 44,
  matched_molit_name: "은계주공", match_method: "exact_norm",
};

function apt(name, tx = trades, address = "은여울로43번길 16") {
  return { name, address, beopjeong_dong: "은계동", transactions_1y: tx };
}

test("동일 단지 반복은 제외하고 세 단지의 같은 집계를 한 묶음으로 보고한다", () => {
  const a = apt("가");
  const b = apt("나", { ...trades, match_method: "substr_same_nums" });
  const c = apt("가", { ...trades, matched_molit_name: "다" }, "다른로 1");
  assert.deepEqual(findDuplicateTrades({ complexes: [a, { ...a }, b, c] }), [[a, b, c]]);
});

test("거래 건수나 평균 중 하나만 달라도 구분한다", () => {
  for (const field of ["sale_count", "sale_avg_manwon", "jeonse_count", "jeonse_avg_manwon", "wolse_count"]) {
    const changed = { ...trades, [field]: trades[field] + 1 };
    assert.deepEqual(findDuplicateTrades({ complexes: [apt("가"), apt("나", changed)] }), [], field);
  }
});

const empty = {
  sale_count: 0, sale_avg_manwon: null, jeonse_count: 0, jeonse_avg_manwon: null,
  wolse_count: 0, matched_molit_name: "주공",
};

test("미매칭, 빈 집계, 거래 없음은 제외한다", () => {
  for (const tx of [null, {}, empty]) {
    assert.deepEqual(findDuplicateTrades({ complexes: [apt("가", tx), apt("나", tx)] }), []);
  }
});

test("월세만 있거나 단건이면 같은 법정동과 원본 단지명을 요구한다", () => {
  for (const tx of [{ ...empty, wolse_count: 15 }, { ...empty, sale_count: 1, sale_avg_manwon: 20000 }]) {
    const a = apt("가", tx);
    const b = apt("나", tx);
    const other = { ...apt("다", tx), beopjeong_dong: "원동" };
    const different = apt("라", { ...tx, matched_molit_name: "주공2" });
    const unknown = apt("마", { ...tx, matched_molit_name: null });
    assert.deepEqual(findDuplicateTrades({ complexes: [a, b, other, different, unknown] }), [[a, b]]);
  }
});

test("CLI는 중복 시 두 단지명을 출력하고 종료 코드 1을 반환한다", () => {
  const script = fileURLToPath(new URL("./check-apt-trades.mjs", import.meta.url));
  for (const complexes of [[apt("가단지")], [apt("가단지"), apt("나단지")]]) {
    const result = spawnSync(process.execPath, [script, "-"], {
      input: JSON.stringify({ complexes }), encoding: "utf8",
    });
    assert.equal(result.status, complexes.length - 1, result.stderr);
    if (result.status) {
      assert.match(result.stderr, /가단지/);
      assert.match(result.stderr, /나단지/);
    }
  }
});

test("원자료 조회명은 건수가 달라도 동일 법정동·연도의 다른 주소에 재사용하지 않는다", () => {
  const a = { ...apt("가"), address: "경기도 오산시 오산로 1", approval_date: "1992-03-01" };
  const b = { ...a, address: "오산로 2", transactions_1y: { ...trades, sale_count: 29, matched_molit_name: "은계 주공" } };
  assert.deepEqual(findSourceConflicts({complexes:[a, b]}), [[a, b]]);
  for (const change of [{approval_date:"1993-01-01"}, {address:"오산로1 (은계동)"}, {beopjeong_dong:"갈곶동"}]) {
    assert.deepEqual(findSourceConflicts({complexes:[a, {...b, ...change}]}), []);
  }
});

test("#15 단지 110곳의 주소·법정동·사용승인 연도를 대조하고 미연결 35곳을 모두 검토했다", () => {
  const read = path => JSON.parse(readFileSync(new URL(path, import.meta.url)));
  const {complexes} = read("../data/apt_profiles.json");
  const {rows} = read("../src/lib/apt-review.json");
  assert.equal(rows.length, 110);
  assert.equal(complexes.length, rows.length);
  assert.equal(new Set(rows.map(r => r.name)).size, rows.length);
  assert.equal(complexes.filter(c => !c.transactions_1y).length, 35);
  assert.deepEqual(findSourceConflicts({complexes}), []);
  const queries = new Set();
  for (const c of complexes) {
    const r = rows.find(r => r.name === c.name);
    assert.equal(r.road, c.address.split("(")[0].replace(/\s/g,"").replace(/^경기도오산시/,""));
    assert.equal(r.year, c.approval_date.slice(0,4));
    assert.equal(r.district, c.beopjeong_dong || "");
    assert.equal(!!r.query, ["confirmed", "searchName"].includes(r.status));
    if (c.transactions_1y) {
      assert.ok(["confirmed","unconfirmed"].includes(r.status));
      if (r.query) assert.equal(r.query, c.transactions_1y.matched_molit_name);
    } else assert.ok(["searchName","ambiguous","differentDistrict","missingDistrict","unresolved"].includes(r.status));
    if (r.query) queries.add(JSON.stringify([r.district, r.year, r.query]));
  }
  assert.equal(rows.filter(r => r.status === "confirmed").length, 75);
  assert.equal(rows.filter(r => r.status === "searchName").length, 27);
  assert.equal(queries.size, 102);
  assert.deepEqual(rows.filter(r=>r.status==="ambiguous").map(r=>r.names),[["동부","삼환"],["원동동아","원동두산"]]);
  assert.equal(rows.filter(r=>r.status==="unresolved").length,6);
  assert.equal(rows.find(r=>r.name==="운암주공3단지").query,"주공3");
  assert.equal(rows.find(r=>r.name==="오산센트럴푸르지오").district,"부산동");
});
