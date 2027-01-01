// Compare official data.go.kr Dataset JSON without downloading HTML or business rows.
import { readFileSync, writeFileSync, realpathSync } from "node:fs";
import { basename, dirname, join, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { isDeepStrictEqual } from "node:util";
import { setTimeout as delay } from "node:timers/promises";

const here = fileURLToPath(import.meta.url);
const root = dirname(dirname(here));
export const evidenceFile = "docs/osan-releases.json";
const read = path => JSON.parse(readFileSync(join(root, path), "utf8"));
export const terms = {
  open: { name: "이용허락범위 제한 없음", url: "https://www.data.go.kr/ugs/selectPortalPolicyView.do" },
  type1: { name: "공공저작물 : 출처표시 (제 1유형)", url: "https://www.kogl.or.kr/info/licenseType1.do" },
};
function requireField(ok, field) {
  if (!ok) throw Error("포털 자료 확인 필요 · " + field);
}

function validDay(date) {
  return typeof date === "string" && /^\d{4}-\d{2}-\d{2}$/.test(date) &&
    Number.isFinite(Date.parse(date)) && new Date(date).toISOString().slice(0, 10) === date;
}

export function metadataURL(id) {
  requireField(typeof id === "string" && /^\d{7,8}$/.test(id), "자료 ID");
  return "https://www.data.go.kr/catalog/" + id + "/fileData.json";
}

function validateItem(row, asOf) {
  const text = v => typeof v === "string" && v.trim() && v.length <= 160 && !/[|<>\r\n]/.test(v);
  requireField(text(row?.name) && text(row.edition), "제목과 배포본명");
  requireField(validDay(row.published) && validDay(row.modified) &&
    row.published <= asOf && row.modified <= asOf, "게시일·수정일");
  requireField(Object.hasOwn(terms, row.license), "이용허락범위");
  requireField(Array.isArray(row.columns) && row.columns.length <= 200 && row.columns.every(text) &&
    row.columns.length === new Set(row.columns).size, "공개 열 이름");
}

// A metadata date is not a reference date for the rows in the CSV.
export function validateReleases(catalog, evidence) {
  const ids = catalog.items.map(item => item.id);
  requireField(validDay(evidence?.checkedOn) && evidence.items && new Set(ids).size === ids.length &&
    Object.keys(evidence.items).length === ids.length, "대조일과 자료 수");
  for (const item of catalog.items) {
    metadataURL(item.id);
    const row = evidence.items[item.id];
    validateItem(row, evidence.checkedOn);
    requireField(row.modified === item.updated, item.id + " 수정일");
  }
}

export function projectRelease(item, d, asOf) {
  metadataURL(item.id);
  requireField(d?.["@context"] === "https://schema.org" && d["@type"] === "Dataset" &&
    d.identifier === item.id && d.url === item.url &&
    d.url === "https://www.data.go.kr/data/" + item.id + "/fileData.do", "자료 ID·주소");
  requireField(d.creator?.name === item.provider && d.encodingFormat === "CSV", "제공기관·형식");
  const license = Object.keys(terms).find(k =>
    d.license?.name === terms[k].name && d.license?.url === terms[k].url);
  requireField(license && d.isAccessibleForFree === true, "이용허락범위·비용");
  requireField(d.variableMeasured == null || Array.isArray(d.variableMeasured), "제공 항목");
  const row = {
    name: d.name, edition: d.alternateName, published: d.datePublished, modified: d.dateModified,
    license, columns: (d.variableMeasured ?? []).map(field => field?.name),
  };
  validateItem(row, asOf);
  return row;
}

export async function getRelease(item, asOf, request = fetch) {
  const url = metadataURL(item.id);
  let data;
  try {
    const response = await request(url, {
      headers: { Accept: "application/ld+json, application/json" },
      redirect: "error", credentials: "omit", signal: AbortSignal.timeout(12000),
    });
    if (response.status !== 200) throw Error();
    // Portal sometimes returns valid JSON with a text/html header. Only parse JSON.
    const bytes = await response.arrayBuffer();
    if (bytes.byteLength > 512 * 1024) throw Error();
    data = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw Error("포털 응답 실패 · 연결 및 JSON 형식 확인");
  }
  return projectRelease(item, data, asOf);
}

export function differences(recorded, latest) {
  return Object.keys(latest).filter(key => !isDeepStrictEqual(recorded?.[key], latest[key]));
}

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
  validateReleases(catalog, saved);
  if (failed || changed) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === here) {
  main().catch(error => {
    console.error(error.code ? "자료 읽기·쓰기 실패 · " + error.code : error.message);
    process.exitCode = 1;
  });
}
