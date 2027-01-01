// node --experimental-strip-types --test scripts/check-camera-route.test.mjs
// Exercise the cold-link API with an isolated, synthetic relay directory.
import assert from "node:assert/strict";
import test from "node:test";
import { registerHooks } from "node:module";

registerHooks({
  resolve(id, ctx, next) {
    if (!ctx.parentURL?.includes("/src/")) return next(id,ctx);
    if (!id.startsWith("@/") && !id.startsWith(".")) return next(id,ctx);
    const url = id.startsWith("@/") ? new URL("../src/" + id.slice(2),import.meta.url) : new URL(id,ctx.parentURL);
    if (id.endsWith(".json")) return {url:url.href,shortCircuit:true,importAttributes:{type:"json"}};
    return next(url.href+".ts",ctx);
  }
});
const {GET} = await import("../src/app/api/cameras/route.ts");

test("처음 여는 CCTV 주소는 좌표와 공식 명칭이 일치하는 한 지점만 비공개 응답으로 보낸다",async t=>{
  const base="https://test-relay.invalid";
  const old=process.env.DATA_PROXY_BASE;
  process.env.DATA_PROXY_BASE=base;
  t.after(()=>{if(old==null)delete process.env.DATA_PROXY_BASE;else process.env.DATA_PROXY_BASE=old});
  const url="https://its.go.kr/first.m3u8";
  const io=t.mock.method(globalThis,"fetch",async address=>{
    assert.equal(address,base+"/its/cameras");
    return Response.json({items:[
      {cctvName:"[국도1] 오산 오산운동장사거리",coordX:127.073,coordY:37.1561,cctvUrl:url},
      {cctvName:"[경부선] 오산",coordX:127.084,coordY:37.1422,cctvUrl:"https://its.go.kr/second.m3u8"},
      {cctvName:"[제2순환선] 세교방음터널2(봉담)",coordX:127.045,coordY:37.1803,cctvUrl:"https://its.go.kr/third.m3u8"}
    ]});
  });
  const read=query=>GET(new Request("https://app.invalid/api/cameras"+query,{headers:{host:"app.invalid"}}));
  const deny=async query=>{
    const r=await read(query);
    assert.equal(r.headers.get("cache-control"),"private, no-store");
    assert.deepEqual(await r.json(),{available:false,url:null});
  };
  for (const q of ["?point=osan-ic","?point=unam","?point=stadium&point=osan","?point=stadium&id=bad","?point=missing"]) await deny(q);
  assert.equal(io.mock.callCount(),0);
  const [a,b]=await Promise.all([read("?point=stadium"),read("")]);
  assert.equal(a.headers.get("cache-control"),"private, no-store");
  assert.deepEqual(await a.json(),{available:true,url});
  assert.equal(b.headers.get("cache-control"),"public, max-age=60");
  const directory=await b.json();
  assert.equal(directory.items.length,3);
  assert.doesNotMatch(JSON.stringify(directory),/https:|m3u8|url/i);
  await deny("?point=segyo-tunnel-2");
  await deny("?point=segyo-underpass-2");
  assert.equal((await (await read("?point=segyo-underpass-3")).json()).url,"https://its.go.kr/third.m3u8");
  assert.equal(io.mock.callCount(),1);
});
