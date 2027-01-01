// Run explicitly after deployment. Resolve the same TS handler on the local checkout.
// Only public paths from DATA_FILES are sent. No key, local file contents or cookies.
import { registerHooks } from "node:module";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";

const production = "https://osan-twin.vercel.app";
const src = new URL("../src/", import.meta.url);
const mapLayers = new Set(["facilities.geojson", "buildings.geojson", "stores.json"]);
const limit = 16 * 1024 * 1024;
const digest = data => createHash("sha256").update(data).digest("hex");

export function destination(args) {
  if (args.length === 0) return production;
  if (args.length === 2 && args[0] === "--local" && /^\d{1,5}$/.test(args[1])) {
    const port = Number(args[1]);
    if (port >= 1 && port <= 65535) return "http://localhost:" + port;
  }
  throw Error("사용법 · npm run check:sources:site [-- --local 3000]");
}

export async function loadHandlers() {
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (id === "next/server") return next("next/server.js", context);
      if (!context.parentURL?.startsWith(src.href) || !(id.startsWith("@/") || id.startsWith("."))) {
        return next(id, context);
      }
      const url = id.startsWith("@/") ? new URL(id.slice(2), src) : new URL(id, context.parentURL);
      if (url.pathname.endsWith(".json")) return { url: url.href, shortCircuit: true, importAttributes: { type: "json" } };
      return next(url.href + ".ts", context);
    },
  });
  try {
    const { GET } = await import("../src/app/api/data/[file]/route.ts");
    const { DATA_FILES } = await import("../src/lib/data.ts");
    const all = await import("../src/app/api/osan-catalog/route.ts");
    const section = await import("../src/app/api/osan-catalog/[category]/route.ts");
    const catalog = [{ path: "/api/osan-catalog", GET: all.GET }];
    for (const { category } of section.generateStaticParams()) {
      if (!/^[a-z0-9-]+$/.test(category)) throw Error("잘못된 카테고리");
      catalog.push({ path: "/api/osan-catalog/" + category, category, GET: section.GET });
    }
    return { GET, files: DATA_FILES, catalog };
  } finally {
    hooks.deregister();
  }
}

// Use compressed responses for large files. Keep plain checks on the manifest,
// edited news and selected facilities to catch representation-specific errors.
export function readers(files) {
  return files.flatMap(file => {
    if (!/^[a-z0-9_]+\.(?:geo)?json$/.test(file)) throw Error("잘못된 다운로드 파일명");
    const queries = ["?format=gzip"];
    if (mapLayers.has(file)) queries.push("?view=map&format=gzip");
    if (["events.json", "manifest.json", "facilities.geojson"].includes(file)) queries.push("");
    if (file === "facilities.geojson") queries.push("?view=map");
    return queries.map(query => ({ file, path: "/api/data/" + file + query, gzip: query.endsWith("gzip") }));
  });
}

async function inspect(response, spec) {
  if (response.status !== 200) throw Error("HTTP " + response.status);
  const mime = response.headers.get("content-type")?.split(";")[0];
  const expected = spec.gzip ? "application/gzip" : spec.file?.endsWith(".geojson") ? "application/geo+json" : "application/json";
  if (mime !== expected) throw Error("응답 형식 불일치");
  let data;
  try {
    if (Number(response.headers.get("content-length")) > limit) throw Error();
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length > limit) throw Error();
    data = spec.gzip ? gunzipSync(bytes, { maxOutputLength: limit }) : bytes;
    JSON.parse(data.toString("utf8"));
  } catch {
    throw Error("파일 크기·압축·JSON 확인 필요");
  }
  return digest(data);
}

export async function compareDownload(site, spec, GET, request = fetch) {
  let local;
  try {
    const expected = await GET(new Request("http://localhost" + spec.path),
      { params: Promise.resolve(spec.category ? { category: spec.category } : { file: spec.file }) });
    local = await inspect(expected, spec);
  } catch {
    throw Error("저장소 공개본 생성 실패");
  }
  let response;
  try {
    response = await request(site + spec.path, {
      signal: AbortSignal.timeout(20000), redirect: "error", credentials: "omit",
    });
  } catch {
    throw Error("대상 서버 연결 실패");
  }
  const remote = await inspect(response, spec);
  if (local !== remote) throw Error("공개 자료 불일치");
}

async function main() {
  const site = destination(process.argv.slice(2));
  const { GET, files, catalog } = await loadHandlers();
  const all = [...readers(files), ...catalog];
  let failed = 0;
  for (const spec of all) {
    try {
      await compareDownload(site, spec, spec.GET ?? GET);
    } catch (error) {
      failed++;
      console.error(spec.path, error.message);
    }
  }
  console.log(site, "공개 파일", files.length, "개 · 생활정보 경로", catalog.length, "개 · 응답 일치", all.length - failed, "· 실패", failed);
  if (failed) process.exitCode = 1;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch(error => {
    console.error(error.message.startsWith("사용법") ? error.message : "공개 응답 검사 초기화 실패");
    process.exitCode = 1;
  });
}
