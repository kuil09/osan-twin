// node --experimental-strip-types --test scripts/check-map-startup.test.mjs
import assert from "node:assert/strict";
import test from "node:test";
import { gzipSync } from "node:zlib";
import { createBaseRequest } from "../src/lib/map/initial-files.ts";

const expected=["terrain.json","buildings.geojson","roads.geojson","water.geojson","landuse.geojson","dong_stats.json"];
function fixture(t,receive) {
  const previousWindow=globalThis.window;
  globalThis.window=globalThis;
  t.after(()=>{if(previousWindow===undefined)delete globalThis.window;else globalThis.window=previousWindow});
  const requests=[];
  t.mock.method(globalThis,"fetch",async(url,{signal})=>{
    const file=new URL(url,"https://example.invalid").pathname.split("/").pop();
    requests.push({file,signal});
    const error=await receive?.(file,signal);
    return error ?? new Response(gzipSync(JSON.stringify({file})));
  });
  return requests;
}

test("지도 모듈 로드가 늦어도 먼저 읽은 기초 파일 6개를 한 번씩만 사용한다",async t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  const requests=fixture(t);
  const base=createBaseRequest();
  assert.equal(requests.length,0);
  base.prepare();
  base.prepare();
  t.mock.timers.tick(16000);
  const loaded=await base.take();
  assert.deepEqual(requests.map(({file})=>file),expected);
  assert.deepEqual(loaded.map(d=>d.file),expected);
  base.cancel();
});

test("홈처럼 렌더러가 먼저 읽은 경우에도 중복 없이 해제한다",async t=>{
  const requests=fixture(t);
  const base=createBaseRequest();
  const ready=base.take();
  base.prepare();
  assert.equal((await ready).length,6);
  assert.equal(requests.length,6);
  base.cancel();
});

test("화면을 떠날 때 대기 중인 자료 요청을 취소하고 새 지도에는 영향이 없다",async t=>{
  let slow=true;
  const requests=fixture(t,(_,signal)=>slow ? new Promise((resolve,reject)=>{
    signal.addEventListener("abort",()=>reject(signal.reason),{once:true});
  }) : null);
  const old=createBaseRequest();
  old.prepare();
  slow=false;
  const next=createBaseRequest();
  next.prepare();
  old.cancel();
  assert.ok(requests.slice(0,6).every(r=>r.signal.aborted));
  assert.ok(requests.slice(6).every(r=>!r.signal.aborted));
  assert.equal((await next.take()).length,6);
  next.cancel();
});

test("모듈을 읽기 전에 실패해도 무한 재요청 없이 사용자가 재시도할 수 있다",async t=>{
  let fail=true;
  const requests=fixture(t,file=>fail&&file==="roads.geojson" ? new Response(null,{status:503}) : null);
  const base=createBaseRequest();
  base.prepare();
  await new Promise(resolve=>setImmediate(resolve));
  await assert.rejects(base.take(),/roads.geojson/);
  assert.equal(requests.length,6);
  assert.ok(requests.every(r=>r.signal.aborted));
  base.cancel();
  fail=false;
  assert.equal((await base.take()).length,6);
  assert.equal(requests.length,12);
  base.cancel();
});
