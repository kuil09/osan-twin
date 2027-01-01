// node --env-file-if-exists=.env.local scripts/build-osaek-pay.mjs
// Gyeonggi's official RegionMnyFacltStus API (server-only GG_OPENAPI_KEY)
// Offline: node scripts/build-osaek-pay.mjs --csv <official-file.csv> --as-of YYYY-MM-DD
// CSV must be a local official export. Do not request a directory, start a
// session, follow redirects, or send an unauthenticated sample query.
// Dataset ID 15058640. Only keep active, matched business names and roads.
import { createReadStream, readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { compileFunction } from "node:vm";
import ts from "typescript";

const lib = new URL("../src/lib/", import.meta.url);
const source = new URL("osaek-pay.ts", lib);
const matcher = {};
const {outputText} = ts.transpileModule(readFileSync(source, "utf8"), {
  compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true},
});
compileFunction(outputText, ["exports", "require"])(matcher, id => {
  if (id === "./osaek-pay-data.json") return {checkedOn: "", merchants: []};
  throw new Error("Unexpected matcher dependency " + id);
});
const read = file => JSON.parse(readFileSync(new URL(file, lib), "utf8"));

export function localPlaces() {
  const places = [];
  function add(group, name, address) {
    if (name && address) places.push({ group, name, address });
  }
  for (const b of read("map/osaek-shops.json").buildings) {
    for (const s of b.shops) add("시장", s.name, [b.address, s.unit].filter(Boolean).join(", "));
  }
  for (const r of read("nearby-shops.json")) add("생활", r.name, r.address || r.road);
  for (const file of ["vets", "local-groceries", "marts"]) {
    for (const r of read("map/" + file + ".json")) add(file, r.name, r.address);
  }
  for (const file of ["clinics", "pharmacies", "places"]) {
    for (const r of read("../../data/" + file + ".json").items) add(file, r.name, r.addr || r.address);
  }
  return places;
}

const maxBytes = 500 * 1024 * 1024;
const register = {};
const registerSource = ts.transpileModule(readFileSync(new URL("live/osaek-register.ts", lib), "utf8"), {
  compilerOptions: {target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS},
});
compileFunction(registerSource.outputText, ["exports"])(register);
const fields = register.registerColumns;
export const eligible = register.activeMerchant;

// Resolve missed, previously published names in groups. No user's location,
// home, search or other inputs are passed to the province.
function missingTerms(previous, active) {
  const lookup = matcher.indexOsaekMerchants(active);
  const missing = previous.filter(r => !lookup(r.name, r.address)).map(r => r.name.trim());
  const terms = new Set();
  for (const name of missing) {
    const word = name.match(/약국|의원|병원|마트|시장|식당|슈퍼|세탁|편의점|헤어|치킨|떡집|빵집|카페|분식|미용|김밥/)?.[0];
    terms.add(word || name);
  }
  if (terms.size > 64) throw new Error("목록 변동이 큽니다. 경기도 공식 파일과 대조하세요.");
  return [...terms];
}

export function fromApi(key, request = fetch, previous = []) {
  return register.readRegister(key, {request, project:eligible,
    recover:active=>missingTerms(previous,active)});
}

// MS949 export. Stream records, including commas, quoted newlines and "".
// Keep only the six relevant columns. Never write the provincial file to disk.
export async function fromCsv(stream, charset = "euc-kr") {
  let bytes = 0, count = 0, columns, width, value = "", quoted = false, afterQuote = false, row = [];
  const active = [];
  function finish() {
    row.push(value.replace(/\r$/, ""));
    value = "";
    if (!columns) {
      width = row.length;
      columns = Object.entries(fields).map(([key, name]) => [key, row.indexOf(name)]);
      if (columns.some(([, i]) => i < 0)) throw new Error("경기 CSV 열을 확인하세요.");
    } else if (row[columns[0][1]] === "오산시" && row.length === width) {
      count++;
      const candidate = eligible(Object.fromEntries(columns.map(([key, i]) => [key, row[i]])));
      if (candidate) active.push(candidate);
    }
    row = [];
  }
  // A few MS949 extension characters are unmappable by ICU. Never match
  // records carrying a replacement character in a name or address.
  const decoder = new TextDecoder(charset);
  for await (const chunk of stream) {
    bytes += chunk.length;
    if (bytes > maxBytes) throw new Error("경기 CSV 용량 초과");
    const block = decoder.decode(chunk, {stream: true});
    for (let i = 0; i < block.length; i++) {
      const ch = block[i];
      if (ch === '"' && (quoted || afterQuote || !value)) {
        if (afterQuote) value += '"';
        quoted = !quoted;
        afterQuote = !quoted;
        continue;
      } else if (!quoted && ch === ",") {
        row.push(value);
        value = "";
      } else if (!quoted && ch === "\n") finish();
      else value += ch;
      afterQuote = false;
    }
  }
  decoder.decode();
  if (quoted) throw new Error("CSV 레코드가 잘렸습니다.");
  if (row.length || value) finish();
  if (count <= 5) throw new Error("오산시 자료가 부족합니다.");
  return { count, active };
}

export function matchOsaekRows(places, entries) {
  const lookup = matcher.indexOsaekMerchants(entries);
  const counts = {};
  const found = new Set();
  for (const { group, name, address } of places) {
    const record = lookup(name, address);
    if (!record) continue;
    counts[group] = (counts[group] ?? 0) + 1;
    found.add(record);
  }
  return { counts, merchants: [...found].sort((a,b) => a.name.localeCompare(b.name, "ko") ||
    a.address.localeCompare(b.address, "ko")) };
}

async function collect() {
  const key = process.env.GG_OPENAPI_KEY?.trim();
  const [flag,path,asOf,stamp,...extra] = process.argv.slice(2);
  const today = new Intl.DateTimeFormat("sv-SE", {timeZone:"Asia/Seoul"}).format(new Date());
  const offline = flag === "--csv";
  if (flag !== undefined && (!offline || !path?.endsWith(".csv") || asOf !== "--as-of" ||
      !/^20\d\d-\d\d-\d\d$/.test(stamp) || !Number.isFinite(Date.parse(stamp)) ||
      new Date(stamp).toISOString().slice(0,10) !== stamp || stamp > today || extra.length))
    throw new Error("공식 파일과 기준일을 함께 지정하세요. --csv <경로> --as-of YYYY-MM-DD");
  const checkedOn = offline ? stamp : today;
  const { count, active, ...coverage } = offline ? await fromCsv(createReadStream(path))
    : await fromApi(key, fetch, read("osaek-pay-data.json").merchants);
  const { counts, merchants } = matchOsaekRows(localPlaces(), active);
  console.info({count, ...coverage, active: active.length, matched: merchants.length, counts});
  if (!counts["시장"] || !counts["생활"] || !counts.clinics || !counts.pharmacies)
    throw new Error("업종별 결과를 확인하세요. 기존 자료를 유지합니다.");
  const snapshot = { checkedOn, source: matcher.osaekPaySource, method: offline ? "csv" : "api", merchants };
  writeFileSync(new URL("osaek-pay-data.json",lib), JSON.stringify(snapshot, null, 2) + "\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await collect();
