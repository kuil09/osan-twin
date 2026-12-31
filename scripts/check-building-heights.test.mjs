// node --experimental-strip-types --test scripts/check-building-heights.test.mjs
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { gunzipSync } from "node:zlib";
import { buildingFacts } from "../src/lib/labels.ts";
import { dataNotice } from "../src/lib/licenses.ts";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(id, ctx, next) {
    if (id === "next/server") return {url:"data:text/javascript,export const NextResponse=Response",shortCircuit:true};
    if (!ctx.parentURL?.startsWith(src.href) || !(id.startsWith("@/") || id.startsWith("."))) return next(id, ctx);
    const url = id.startsWith("@/") ? new URL(id.slice(2), src) : new URL(id, ctx.parentURL);
    if (id.endsWith(".json")) return { url: url.href, shortCircuit: true, importAttributes: { type:"json" } };
    return next(url.href+".ts",ctx);
  },
});
const { GET } = await import("../src/app/api/data/[file]/route.ts");
const { buildBuildings, createProjector } = await import("../src/lib/map/meshes.ts");
const file = "buildings.geojson";
const read = name => readFileSync(new URL("../data/"+name,import.meta.url));
const digest = raw => createHash("sha256").update(raw).digest("hex");
const raw = read(file);
const data = JSON.parse(raw);
const props = data.features.map(f=>f.properties);

test("원본 윤곽과 순서, 새 표제부 식별자 일대일 대응, 분류별 수 일치", () => {
  const meta = JSON.parse(read("manifest.json")).files.find(m=>m.file===file);
  assert.equal(raw.length,meta.bytes);
  assert.equal(digest(raw),meta.sha256);
  assert.equal(digest(JSON.stringify(data.features.map(f=>[f.properties.id,f.geometry]))),
    "9e1f7128b95852fd2f0d5f2b8a05c0b19f372190a562660426ea3880045883e4");
  assert.equal(new Set(props.map(p=>p.id)).size,9108);
  const newRows = props.filter(p=>p.rg_pk);
  assert.equal(newRows.length,351);
  assert.equal(new Set(newRows.map(p=>p.rg_pk)).size,newRows.length);
  assert.equal(newRows.filter(p=>p.rg_match==="apartment_complex_dong_number").length,324);
  assert.equal(props.filter(p=>p.rg_match).length,2047);
  const counts = {};
  for (const p of props) {
    counts[p.hs]=(counts[p.hs]??0)+1;
    assert.ok(data.height_notes[p.hs] && Number.isFinite(p.h) && p.h>0);
    if (p.rg_match) assert.equal(p.fl,p.rg_fl,p.id);
    if (p.rg_pk) {
      assert.ok(p.rg_year && p.rg_fl>=1 && p.rg_use);
      assert.equal(p.h_est,undefined);
      assert.equal(p.fl_min,undefined);
      if (p.hs==="bldrgst_floors") assert.equal(p.h,Number((p.rg_fl*3.2).toFixed(1)));
    }
  }
  assert.deepEqual(counts,{estimated_default:5737,overture_measured:854,bldrgst_height:1297,
    bldrgst_floors:266,floors_derived:31,floors_derived_local:923});
});

test("메시와 상세는 같은 높이를 사용하고 대장 층수 기반 높이도 추정으로 구분",t=>{
  const terrain=JSON.parse(read("terrain.json"));
  const {geometry,records,pick}=buildBuildings(data,terrain,createProjector(terrain));
  t.after(()=>geometry.dispose());
  assert.equal(records.length,props.length);
  const pos=geometry.getAttribute("position");
  const low=records.map(()=>Infinity), high=records.map(()=>-Infinity);
  for(let i=0;i<pos.count;i++) {
    const k=pick[Math.floor(i/3)];
    low[k]=Math.min(low[k],pos.getY(i));
    high[k]=Math.max(high[k],pos.getY(i));
  }
  for (const [i,record] of records.entries()) {
    const p=props[i], result=buildingFacts(record);
    assert.equal(record.h,p.h);
    if (p.rg_pk) assert.ok(Math.abs(high[i]-low[i]-p.h)<0.001,p.id);
    assert.equal(record.hs,p.hs);
    assert.equal(Boolean(result.tag), !["bldrgst_height","overture_measured"].includes(p.hs));
    assert.doesNotMatch(result.height,/실측/);
    if (record.rg_fl) assert.equal(result.floors,"건축물대장 지상 "+p.rg_fl+"층");
  }
  const conflict=props.find(p=>p.id==="4f9f8807-20c6-4bb6-9f69-e1197c005d6b");
  assert.equal(conflict.rg_match,undefined);
  assert.equal(conflict.fl,16);
  assert.equal(conflict.h,47);
  for (const [id,floors,h] of [["2f113c56-",15,42.85],["45609b92-",29,82.45],["fa7c45c7-",5,16]]) {
    const p=props.find(p=>p.id.startsWith(id));
    assert.deepEqual([p.rg_fl,p.h],[floors,h]);
  }
});

test("압축 및 일반 지도 응답의 높이·좌표·이용조건 일치",async t=>{
  const get = suffix=>GET(new Request("https://example.org/api/data/"+file+"?view=map"+suffix),
    {params:Promise.resolve({file})});
  const plain=await (await get("")).text();
  const gzip=await get("&format=gzip");
  const bytes=Buffer.from(await gzip.arrayBuffer());
  t.diagnostic("지도 gzip "+bytes.length+" bytes");
  assert.equal(gzip.headers.get("content-type"),"application/gzip");
  assert.equal(gunzipSync(bytes).toString(),plain);
  const map=JSON.parse(plain);
  assert.deepEqual(map._license,dataNotice(file));
  assert.match(map.height_notes.rg_pk,/15044720/);
  assert.deepEqual(map.features.map(f=>[f.properties.id,f.properties.h,f.properties.hs,f.properties.rg_pk]),
    props.map(p=>[p.id,p.h,p.hs,p.rg_pk]));
});
