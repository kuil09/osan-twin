// Compare official data.go.kr Dataset JSON without downloading HTML or business rows.
import { readFileSync, writeFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { requireField, getRelease, differences, validateReleases } from "./portal-release-core.mjs";
export { terms, getRelease, differences, metadataURL, validateReleases, projectRelease } from "./portal-release-core.mjs";
import { setTimeout as delay } from "node:timers/promises";

const here = fileURLToPath(import.meta.url);
const root = dirname(dirname(here));
export const evidenceFile = "docs/osan-releases.json";
const read = path => JSON.parse(readFileSync(join(root, path), "utf8"));
function candidatePath(args) {
  if (!args.length) return;
  if (args.length !== 2 || args[0] !== "--candidate" || !args[1].endsWith(".json"))
    throw Error("사용법 · npm run check:sources:portal [-- --candidate 저장소_밖/파일.json]");
  const dir = realpathSync(dirname(args[1]));
  requireField(dir !== root && !dir.startsWith(root + sep), "저장소 밖에 후보 파일을 지정하세요");
  return join(dir, basename(args[1]));
}

async function main() {
  const output = candidatePath(process.argv.slice(2));
  const catalog = read("src/lib/osan-catalog.json");
  const saved = read(evidenceFile);
  validateReleases(catalog, saved);
  const checkedOn = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
  const candidate = { checkedOn, items: {} };
  let failed = 0;
  let changed = 0;
  for (const item of catalog.items) {
    try {
      const row = await getRelease(item, checkedOn);
      candidate.items[item.id] = row;
      const fields = differences(saved.items[item.id], row);
      if (item.updated !== row.modified && !fields.includes("modified")) fields.push("modified");
      if (fields.length) {
        changed++;
        console.error(item.id, "재검토", fields.join(", "));
      }
    } catch (error) {
      failed++;
      console.error(item.id, error.message);
    }
    await delay(500);
  }
  const total = catalog.items.length;
  console.log("공식 배포 정보", total, "종 · 일치", total - failed - changed, "· 변경", changed, "· 확인 실패", failed);
  if (output && !failed) {
    const rows = Object.entries(candidate.items).map(([id, item]) => "    " + JSON.stringify(id) + ": " + JSON.stringify(item));
    const text = '{\n  "checkedOn": "' + checkedOn + '",\n  "items": {\n' + rows.join(",\n") + "\n  }\n}\n";
    writeFileSync(output, text, { flag: "wx", mode: 0o600 });
    console.log("검토용 후보 파일을 생성했습니다.");
  }
  if (failed || changed) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === here) {
  main().catch(error => {
    console.error(error.code ? "자료 읽기·쓰기 실패 · " + error.code : error.message);
    process.exitCode = 1;
  });
}
