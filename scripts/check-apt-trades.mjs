import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const normalized = text => text?.normalize("NFKC").replace(/\s+/gu, "").toLowerCase();

// Separate from the numeric fingerprint. A partial refresh may change the
// counts while still attaching the same source to two distinct addresses.
export function findSourceConflicts({complexes}) {
  const groups = new Map();
  for (const c of complexes) {
    const source = normalized(c.transactions_1y?.matched_molit_name);
    const district = normalized(c.beopjeong_dong);
    const year = c.approval_date?.match(/^\d{4}/)?.[0];
    const address = normalized(c.address?.split("(")[0])?.replace(/^경기도오산시/, "");
    if (!source || !district || !year || !address) continue;
    const key = JSON.stringify([source, district, year]);
    if (!groups.has(key)) groups.set(key, new Map());
    groups.get(key).set(address, c);
  }
  return [...groups.values()].filter(g => g.size > 1).map(g => [...g.values()]);
}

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
    const source = normalized(tx.matched_molit_name);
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
  const conflicts = findSourceConflicts(profiles);
  for (const group of conflicts) console.error("조회명 중복 주소", group.map(c => c.name));
  const linked = profiles.complexes.filter(c => c.transactions_1y);
  const mismatch = (profiles.total_complexes != null && profiles.total_complexes !== profiles.complexes.length) ||
    (profiles.joined_with_molit_tx != null && profiles.joined_with_molit_tx !== linked.length);
  if (mismatch) console.error("프로필 단지 수 또는 연결 수 불일치");
  if (duplicates.length || conflicts.length || mismatch) process.exitCode = 1;
}
