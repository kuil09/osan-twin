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
    assert.equal(u.searchParams.get("cctvType"),"4");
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

test("단일 XML CCTV와 여러 XML data 행을 좌표 및 제공 도메인으로 재검증한다",async t=>{
  const row=`<data><cctvname>${camera.cctvName}</cctvname><coordx>${camera.coordX}</coordx><coordy>${camera.coordY}</coordy><cctvurl><![CDATA[${camera.cctvUrl}]]></cctvurl></data>`;
  const ctx=setup(t,type=>new Response(`<?xml version="1.0"?><response>${row}${type==="ex"?row.replace("cctv.its.go.kr","cctv.its.go.kr.bad.invalid"):""}</response>`));
  const {items,reports}=await ctx.read();
  assert.deepEqual(items,[camera,camera]);
  assert.equal(reports[0].reported,2);
  assert.equal(reports[0].rejected.provider,1);
});
test("인증 거절 오류는 제공기관 숫자 코드만 남기며 다른 포트로 재요청하지 않는다",async t=>{
  const ctx=setup(t,type=>Response.json({header:{resultCode:type==="ex"?4005:key,resultMsg:key}},{status:401}));
  const result=await ctx.read();
  assert.deepEqual(result.reports.map(r=>r.status),["http-401-4005","http-401"]);
  assert.ok(!JSON.stringify([result,ctx.state()]).includes(key));
  await ctx.read();
  assert.equal(ctx.io.mock.callCount(),2);
});
test("영상 전용 승인키가 있으면 속도 조회용 키와 분리한다",async t=>{
  const io=t.mock.method(globalThis,"fetch",url=>{
    assert.equal(new URL(url).searchParams.get("apiKey"),"cctv-only");
    return Response.json({body:{items:[camera]}});
  });
  const store=new Map();
  const dir=new TrafficCameraCache({storage:{get:async k=>store.get(k),put:async(k,v)=>store.set(k,v)}},{ITS_API_KEY:key,ITS_CCTV_API_KEY:"  cctv-only "});
  const res=await dir.fetch(new Request("https://camera.invalid/"));
  assert.equal(io.mock.callCount(),2);
  assert.equal((await res.json()).items.length,2);
});
