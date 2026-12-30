import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { findDuplicateTrades } from "./check-apt-trades.mjs";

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
