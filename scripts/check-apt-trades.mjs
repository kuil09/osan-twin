import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

function tradeKey({ transactions_1y: tx, beopjeong_dong }) {
  if (!tx) return null;
  const { sale_count, sale_avg_manwon, jeonse_count, jeonse_avg_manwon, wolse_count } = tx;
  const counts = [sale_count, jeonse_count, wolse_count];
  if (!counts.every((n) => Number.isSafeInteger(n) && n >= 0)) return null;
  if (!counts.some(Boolean)) return null;

  const key = [sale_count, sale_avg_manwon, jeonse_count, jeonse_avg_manwon, wolse_count];
  // 월세 건수나 단 한 건의 가격은 우연히 같을 수 있어 원본 매칭 정보도 확인한다.
  const hasPrice = (sale_count > 0 && sale_avg_manwon > 0) ||
    (jeonse_count > 0 && jeonse_avg_manwon > 0);
  if (!hasPrice || sale_count + jeonse_count + wolse_count === 1) {
    const dong = beopjeong_dong?.trim();
    const source = tx.matched_molit_name?.trim();
    if (!dong || !source) return null;
    key.push(dong, source);
  }
  return JSON.stringify(key);
}

export function findDuplicateTrades({ complexes }) {
  const groups = new Map();
  for (const complex of complexes) {
    const key = tradeKey(complex);
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, new Map());
    const { name, address, beopjeong_dong } = complex;
    const id = JSON.stringify([name.trim(), address?.trim() || beopjeong_dong?.trim()]);
    groups.get(key).set(id, complex);
  }
  return [...groups.values()]
    .filter((group) => group.size > 1)
    .map((group) => [...group.values()]);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const file = process.argv[2] ?? new URL("../data/apt_profiles.json", import.meta.url);
  const profiles = JSON.parse(readFileSync(file === "-" ? 0 : file, "utf8"));
  const duplicates = findDuplicateTrades(profiles);
  console.log(`전체 ${profiles.complexes.length}개 단지, 실거래 중복 의심 ${duplicates.length}개 묶음`);
  for (const group of duplicates) {
    console.error("중복 의심", JSON.stringify(group[0].transactions_1y));
    for (const { name, address, transactions_1y } of group) {
      console.error(`  ${name} (${address}) → ${transactions_1y.matched_molit_name ?? "미상"}`);
    }
  }
  if (duplicates.length) process.exitCode = 1;
}
