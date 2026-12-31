import assert from "node:assert/strict";
import test from "node:test";
import { TrafficCameraCache } from "./src/traffic-cameras.ts";

const key="test-private-fixture";
const camera={cctvName:"[경부선]오산",coordX:127.08417,coordY:37.14222,cctvUrl:"https://cctv.its.go.kr/path/test.m3u8"};
function setup(t,send,initial){
  let now=Date.parse("2027-01-01T10:00:00+09:00"),st=initial;
  t.mock.method(Date,"now",()=>now);
  const io=t.mock.method(globalThis,"fetch",(url,opts)=>{
    assert.equal(opts.redirect,"manual");
    const u=new URL(url);
    assert.equal(u.origin,"https://openapi.its.go.kr:9443");
    assert.equal(u.pathname,"/cctvInfo");
    assert.equal(u.searchParams.get("apiKey"),key);
    return send(u.searchParams.get("type"));
  });
  const storage={get:async()=>structuredClone(st),put:async(_,v)=>{st=structuredClone(v)}};
  const dir=new TrafficCameraCache({storage},{ITS_API_KEY:key});
  const read=async (params="")=>dir.fetch(new Request("https://camera.invalid/"+params)).then(r=>r.json());
  return {io,read,change:ms=>{now+=ms},state:()=>st};
}
test("한 번 열린 오산 CCTV 목록은 모든 사용자가 공유하며 스트림을 중계하지 않는다",async t=>{
  const ctx=setup(t,type=>Response.json({response:{header:{resultCode:"00"},body:{items:type==="ex"?[camera]:[]}}}));
  const [a,b]=await Promise.all([ctx.read(),ctx.read()]);
  assert.deepEqual(a,b);
  assert.deepEqual(a.items,[camera]);
  assert.equal(a.refresh.calls,2);
  await ctx.read();
  ctx.change(2*3600000-1);
  await ctx.read();
  assert.equal(ctx.io.mock.callCount(),2);
  ctx.change(1);
  await ctx.read();
  assert.equal(ctx.io.mock.callCount(),4);
});
test("요청 범위·영상 제공처를 고정하고 키·검색값·리디렉션·이상 좌표를 배제한다",async t=>{
  const other=[
    {...camera,cctvUrl:camera.cctvUrl+"?token="+key},
    {...camera,cctvName:key},
    {...camera,cctvUrl:"https://its.go.kr.evil.invalid/test.m3u8"},
    {...camera,coordX:125},
    {...camera,cctvUrl:"http://its.go.kr/test.m3u8"},
  ];
  const ctx=setup(t,type=>type==="ex"?Response.json({body:{items:other}}):new Response(null,{status:302,headers:{Location:"https://example.invalid/"+key}}));
  assert.deepEqual((await ctx.read("?type=anything")).items,[]);
  assert.equal(ctx.io.mock.callCount(),0);
  const a=await ctx.read();
  assert.deepEqual(a.items,[]);
  assert.equal(ctx.io.mock.callCount(),2);
  assert.ok(!JSON.stringify([a,ctx.state()]).includes(key));
  assert.ok(!JSON.stringify(a).includes("invalid/"));
});
test("통신 실패도 두 호출로 계산하고 월 상한을 넘지 않는다",async t=>{
  const fail=()=>{throw new DOMException("upstream "+key,"TimeoutError")};
  const ctx=setup(t,fail);
  const a=await ctx.read();
  assert.deepEqual(a.items,[]);
  assert.equal(a.refresh.calls,2);
  ctx.change(14*60000);
  assert.equal((await ctx.read()).refresh.calls,2);
  ctx.change(60000);
  assert.equal((await ctx.read()).refresh.calls,4);
  ctx.state().calls=900;
  ctx.change(4*3600000);
  assert.equal((await ctx.read()).refresh.calls,900);
  assert.equal(ctx.io.mock.callCount(),4);
  ctx.change(31*24*3600000);
  assert.equal((await ctx.read()).refresh.calls,2);
});
