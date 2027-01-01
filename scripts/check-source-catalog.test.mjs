import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { audit, envNames, owners, rebuildManifest, sourceLink, sourceShape } from "./check-sources.mjs";

test("checkout has an up-to-date, offline handoff and unchanged original package identity", () => {
  assert.match(audit(), /^정보 묶음 \d+개 · 데이터 및 점토 에셋 \d+개 · API \d+개/);
  const catalog = JSON.parse(readFileSync(new URL("../docs/source-catalog.json", import.meta.url)));
  for (const item of catalog) {
    assert.ok(item.sources.length || ["community","usage","system"].includes(item.id),item.id);
  }
});

test("a route or data file must have exactly one owner, including unfamiliar files in wildcard directories", () => {
  const pair = [{id:"bus",files:["data/bus_shapes/*.json"]}, {id:"city",files:["data/events.json"]}];
  const ok = ["data/bus_shapes/GGB123.json","data/events.json"];
  assert.equal(owners(pair,ok,"files").get(ok[0]).id,"bus");
  assert.throws(() => owners(pair,ok.slice(0,1),"files"),/목록에만 있는/);
  assert.throws(() => owners([...pair,pair[1]],ok,"files"),/중복/);
  assert.throws(() => owners(pair,[...ok,"data/bus_shapes/copy.json"],"files"),/등록 누락/);
  assert.throws(() => owners([],["school-meals"],"routes"),/등록 누락/);
  assert.throws(() => owners([{id:"icons",files:["public/clay/*"]}],["public/clay/icon.webp","public/clay/private.pdf"],"files"),/등록 누락/);
});

test("legacy manifest retains provenance and recomputes bytes, decimal MB and digest without following paths", () => {
  const old = {generated_at_kst:"2000-01-01T12:00:00+09:00",files:[{file:"events.json",license:"fixture"}]};
  const body = Buffer.alloc(1024*1024,32);
  const pack = rebuildManifest(old, () => body);
  assert.equal(pack.generated_at_kst,old.generated_at_kst);
  assert.equal(pack.files[0].license,"fixture");
  assert.equal(pack.total_bytes,body.length);
  assert.equal(pack.max_file_mb,1.049);
  assert.equal(pack.files[0].sha256,createHash("sha256").update(body).digest("hex"));
  assert.deepEqual(rebuildManifest(pack,()=>body),pack);
  assert.throws(()=>rebuildManifest({files:[{file:"../file.json"}]},()=>body),/이름/);
  assert.throws(()=>rebuildManifest({files:[...old.files,...old.files]},()=>body),/목록/);
});

test("summaries only use structural counts and known date fields", () => {
  assert.equal(sourceShape("a.geojson",JSON.stringify({ features:[{title:"skip"}], asOf:"2026-01-02T10:00:00",phone:"skip"})), "features 1 · asOf 2026-01-02");
  assert.equal(sourceShape("a.json","[1,2,3]"),"배열 3");
  assert.equal(sourceShape("a.csv","skip"),"");
  assert.throws(()=>sourceShape("bad.json","null"));
  assert.throws(()=>sourceShape("bad.json","{"));
});

test("only setting names and public https references are eligible", () => {
  assert.deepEqual(envNames('process.env.ZZ; env["CC"]; env("AA"); env?.AA; os.getenv("EE"); os.environ.get("FF");'),
    ["AA","CC","EE","FF","ZZ"]);
  assert.equal(sourceLink("https://example.org/data?id=1"),"https://example.org/data?id=1");
  for (const part of ["http://example.org/", "https://a:b@example.org/", "https://example.org/?ServiceKey=x",
      "https://example.org/?ACCESS_TOKEN=x","https://example.org/?%4bEY=x","https://example.org/?signature=x"])
    assert.throws(()=>sourceLink(part),/공개 출처/);
});

test("a missing importer, new endpoint, unlisted setting, stale snapshot or broken guide fails offline until reconciled", async (t) => {
  const base=mkdtempSync(join(tmpdir(),"osan-source-test-"));
  t.after(()=>rmSync(base,{recursive:true,force:true}));
  const put=(name,body)=>{
    const file=join(base,name);
    mkdirSync(dirname(file),{recursive:true});
    writeFileSync(file,typeof body==="string"?body:JSON.stringify(body));
  };
  for (const dir of ["scripts","relay/src","migrations","public"]) mkdirSync(join(base,dir),{recursive:true});
  copyFileSync(new URL("./check-sources.mjs", import.meta.url),join(base,"scripts/check-sources.mjs"));
  for (const file of ["README.md","AGENTS.md","relay/README.md","docs/architecture.md","docs/production.md","src/view.ts","scripts/check-demo.mjs"]) put(file,"");
  put("src/lib/data.ts",'export const DATA_FILES = ["events.json"];');
  put("data/events.json",{items:[1]});
  put("data/manifest.json",{files:[{file:"events.json"}]});
  put("src/app/api/demo/route.ts","export function GET() {}");
  put("docs/source-catalog.json",[{id:"demo",title:"일정",guide:"architecture.md",origin:"테스트 제공자",use:"표시",sources:["https://example.org"],
    files:["data/manifest.json","data/events.json"],code:["src/lib/data.ts"],views:["src/view.ts"],routes:["demo"],tests:["scripts/check-demo.mjs"]}]);
  const mod=await import(pathToFileURL(join(base,"scripts/check-sources.mjs")).href);
  assert.throws(()=>mod.audit({write:true}),/manifest/);
  mod.audit({write:true,refreshManifest:true});
  assert.equal(mod.audit(),mod.audit());
  put("src/view.ts","export const display=1;");
  assert.throws(()=>mod.audit(),/출처 문서/);
  mod.audit({write:true});
  put("src/app/api/demo/route.ts","export function GET() { return process.env.DEMO_NAME }");
  assert.throws(()=>mod.audit({write:true}),/DEMO_NAME/);
  put("docs/architecture.md","`DEMO_NAME`");
  mod.audit({write:true});
  put("src/app/api/new/route.ts","export function GET() {}");
  assert.throws(()=>mod.audit({write:true}),/등록 누락/);
  rmSync(join(base,"src/app/api/new"),{recursive:true});
  put("scripts/import-new.py","");
  assert.throws(()=>mod.audit({write:true}),/등록 누락/);
  rmSync(join(base,"scripts/import-new.py"));
  put("data/events.json",{items:[2]});
  assert.throws(()=>mod.audit({write:true}),/events.json/);
  mod.audit({write:true,refreshManifest:true});
  put("AGENTS.md","[없는 문서](docs/lost.md)");
  assert.throws(()=>mod.audit(),/lost.md/);
});
