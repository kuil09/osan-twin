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
    assert.match(u.searchParams.get("cctvType"),/^[45]$/);
    assert.equal(u.searchParams.get("apiKey"),key);
    assert.equal(u.searchParams.get("getType"),"xml");
    for (const k of ["minX","maxX","minY","maxY"]) assert.match(u.searchParams.get(k),/^\d+\.\d{6}$/);
    return send(u.searchParams.get("type"),u.searchParams.get("cctvType"));
  });
  const storage={get:async()=>structuredClone(st),put:async(_,v)=>{st=structuredClone(v)}};
  const env={ITS_API_KEY:key};
  let dir=new TrafficCameraCache({storage},env);
  const read=async (params="")=>dir.fetch(new Request("https://camera.invalid/"+params)).then(r=>r.json());
  return {io,read,env,storage,change:ms=>{now+=ms},state:()=>st,
    restart:()=>{dir=new TrafficCameraCache({storage},env)}};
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

test("ITS 4009 연계 장애만 다음 갱신에서 HTTPS MP4로 전환하고 4005는 보존한다",async t=>{
  const calls=[];
  let current=0;
  const ctx=setup(t,async(type,rendition)=>{
    assert.equal(++current,1);
    calls.push({type,rendition});
    await Promise.resolve();
    current--;
    if(rendition==="4")return Response.json({header:{resultCode:4009}},{status:401});
    return Response.json({header:{resultCode:4005}},{status:401});
  });
  await ctx.read();
  ctx.change(14*60000);
  await ctx.read();
  assert.deepEqual(calls.map(a=>a.rendition),["4","4"]);
  ctx.change(60000);
  const next=await ctx.read();
  assert.equal(next.refresh.calls,4);
  assert.deepEqual(calls.map(a=>a.rendition),["4","4","5","5"]);
  ctx.change(16*60000);
  assert.equal((await ctx.read()).refresh.calls,4);
});
test("ITS가 발급한 확장자 없는 KTICT 경로만 명시한 HTTPS 형식으로 유지한다",async t=>{
  const path="https://cctvsec.ktict.co.kr/123456/"+"A+bc".repeat(24)+"==";
  const data={cctvname:"[경부선] 오산",coordx:127.08417,coordy:37.14222,cctvurl:path,cctvtype:4,cctvformat:"HLS"};
  const ctx=setup(t,type=>Response.json({response:{data:type==="its"?[]:[data,
    {...data,cctvtype:5}, {...data,cctvurl:path+"?token=secret"},
    {...data,cctvurl:path.replace("ktict.co.kr","ktict.co.kr.evil.invalid")},
    {...data,cctvurl:path.replace("123456","admin")}, {...data,cctvurl:path.replace("A+bc",key)}]}}));
  const result=await ctx.read();
  assert.deepEqual(result.items,[{...camera,cctvName:data.cctvname,cctvUrl:path,cctvType:"4"}]);
});

test("XML 및 JSON의 동형 401 응답에서 정해진 원인만 남기고 본문과 인증 정보는 폐기한다",async t=>{
  const ctx=setup(t,type=>type==="ex"
    ? new Response(`<response><header><resultCode>4009</resultCode><resultMsg>CCTV Open API 연계 중 오류가 발생했습니다. ${key}</resultMsg></header></response>`,{status:401})
    : Response.json({header:{resultCode:"4005",resultMsg:"요청한 API는 인증키 신청 항목에 포함되어 있지 않습니다. "+key}},{status:401}));
  const data=await ctx.read();
  assert.deepEqual(data.reports.map(i=>[i.status,i.detail]),[["http-401-4009","cctv-relay"],["http-401-4005","service-not-enabled"]]);
  assert.doesNotMatch(JSON.stringify([data,ctx.state()]),/test-private|신청|resultMsg/);
});

test("등록되지 않은 CCTV 서비스가 4009를 보내도 형식을 바꾸거나 매번 재요청하지 않는다",async t=>{
  const ctx=setup(t,(_type,rendition)=>{
    assert.equal(rendition,"4");
    return Response.json({header:{resultCode:"4009", resultMsg:"요청한 API는 인증키 신청 항목에 포함되어 있지 않습니다."}},{status:401});
  });
  await ctx.read();
  ctx.change(15*60000);
  assert.equal((await ctx.read()).refresh.calls,2);
  ctx.change(23*3600000);
  const second=await ctx.read();
  assert.equal(second.reports[0].detail,"service-not-enabled");
  assert.deepEqual(second.items,[]);
  assert.equal(second.refresh.calls,2);
  ctx.change(3600000);
  assert.equal((await ctx.read()).refresh.calls,4);
  assert.equal(ctx.io.mock.callCount(),4);
});

test("동일 키 승인 시 이전 거절만 한 번 갱신하며 호출 예산과 동시 요청 병합을 유지한다",async t=>{
  let enabled=false;
  const ctx=setup(t,type=>enabled
    ? Response.json({body:{items:type==="ex"?[camera]:[]}})
    : Response.json({header:{resultCode:"4009",resultMsg:"요청한 API는 인증키 신청 항목에 포함되어 있지 않습니다."}},{status:401}));
  assert.equal((await ctx.read()).refresh.calls,2);
  ctx.change(3600000);
  const approval=new Date(Date.now()).toISOString();
  enabled=true;
  for (const value of ["invalid",new Date(Date.now()+1).toISOString(),new Date(ctx.state().attemptedAt).toISOString()]){
    ctx.env.ITS_CCTV_APPROVED_AT=String(value);
    assert.equal((await ctx.read()).refresh.calls,2);
  }
  ctx.env.ITS_CCTV_APPROVED_AT=approval;
  assert.deepEqual((await ctx.read("?force=1")).items,[]);
  assert.equal(ctx.io.mock.callCount(),2);
  const [a,b]=await Promise.all([ctx.read(),ctx.read()]);
  assert.deepEqual(a,b);
  assert.deepEqual(a.items,[camera]);
  assert.equal(a.refresh.calls,4);
  ctx.change(1000);
  ctx.env.ITS_CCTV_APPROVED_AT=new Date(Date.now()).toISOString();
  assert.equal((await ctx.read()).refresh.calls,4);
  assert.equal(ctx.io.mock.callCount(),4);
});
test("승인 뒤에도 거절되면 하루 대기를 복원하며 승인으로 월 한도를 넘을 수 없다",async t=>{
  const ctx=setup(t,()=>Response.json({header:{resultCode:4009,resultMsg:"승인되지 않은 상태"}},{status:401}));
  await ctx.read();
  ctx.change(60000);
  ctx.env.ITS_CCTV_APPROVED_AT=new Date(Date.now()).toISOString();
  assert.equal((await ctx.read()).refresh.calls,4);
  ctx.change(15*60000);
  assert.equal((await ctx.read()).refresh.calls,4);
  ctx.state().calls=900;
  ctx.env.ITS_CCTV_APPROVED_AT=new Date(Date.now()).toISOString();
  assert.equal((await ctx.read()).refresh.calls,900);
  assert.equal(ctx.io.mock.callCount(),4);
});

test("ITS 429 응답 직후 두 번째 종류를 요청하지 않고 지정 대기를 지킨다",async t=>{
  let limited=true;
  const ctx=setup(t,()=>limited ? new Response("private-provider-text",{status:429,headers:{"Retry-After":"14400"}})
    : Response.json({body:{items:[camera]}}));
  const result=await ctx.read();
  assert.equal(ctx.io.mock.callCount(),1);
  assert.equal(result.refresh.calls,1);
  assert.equal(result.reports[0].status,"http-429");
  assert.doesNotMatch(JSON.stringify(ctx.state()),/private-provider/);
  ctx.change(4*3600_000-1);
  ctx.env.ITS_CCTV_APPROVED_AT=new Date(Date.now()-1).toISOString();
  await ctx.read();
  assert.equal(ctx.io.mock.callCount(),1);
  limited=false;
  ctx.change(1);
  const next=await ctx.read();
  assert.equal(next.refresh.calls,3);
  assert.equal(next.items.length,2);
});

test("ITS 월간 한도 응답은 다음 한국 월까지 중단하고 기존 정상 그룹의 2시간 만료를 유지한다",async t=>{
  const ctx=setup(t,type=>type==="ex"?Response.json({body:{items:[camera]}})
    :Response.json({header:{resultCode:"4009",resultMsg:"월간 API 호출 한도를 초과했습니다."}},{status:401}));
  const result=await ctx.read();
  assert.equal(result.items.length,1);
  assert.equal(result.reports[1].detail,"quota");
  ctx.change(2*3600_000);
  assert.equal((await ctx.read()).items.length,0);
  ctx.change(29*24*3600_000);
  await ctx.read();
  assert.equal(ctx.io.mock.callCount(),2);
  ctx.change(36*3600_000-1);
  await ctx.read();
  assert.equal(ctx.io.mock.callCount(),2);
  ctx.change(1);
  assert.equal((await ctx.read()).refresh.calls,2);
  assert.equal(ctx.io.mock.callCount(),4);
});

const feb=Date.parse("2027-02-01T00:00:00+09:00");
const mar=Date.parse("2027-03-01T00:00:00+09:00");
const grantDenied=()=>Response.json({header:{resultCode:"4009",resultMsg:"월간 API 호출 한도를 초과했습니다."}},{status:401});

test("두 도로 유형의 요청 사이에 한국 월이 바뀌면 남은 한 건을 새 달에서 먼저 예약한다",async t=>{
  const sends=[];
  const ctx=setup(t,type=>{
    const {month,calls}=ctx.state();
    sends.push([type,month,calls]);
    if(type==="ex")ctx.change(2_000);
    return Response.json({body:{items:[camera]}});
  },{month:"2027-01",calls:898,attemptedAt:0,next:0});
  ctx.change(feb-1_000-Date.now());
  const [a,b]=await Promise.all([ctx.read(),ctx.read()]);
  assert.deepEqual(a,b);
  assert.deepEqual(sends,[["ex","2027-01",900],["its","2027-02",1]]);
  assert.deepEqual(a.refresh,{month:"2027-02",calls:1,monthlyCap:900});
  assert.equal(a.items.length,2);
  ctx.restart();
  ctx.change(2*3600_000-2_001);
  assert.equal((await ctx.read()).refresh.calls,1);
  assert.equal(ctx.io.mock.callCount(),2);
  ctx.change(1);
  assert.equal((await ctx.read()).refresh.calls,3);
  assert.equal(ctx.io.mock.callCount(),4);
});

test("새 달에 보낸 두 번째 CCTV 요청이 월 한도에 도달하면 그 달 말까지 보류한다",async t=>{
  const ctx=setup(t,type=>{
    if(type==="its")return grantDenied();
    ctx.change(2_000);
    return Response.json({body:{items:[camera]}});
  });
  ctx.change(feb-1_000-Date.now());
  const result=await ctx.read();
  assert.equal(result.refresh.calls,1);
  assert.equal(result.items.length,1);
  assert.equal(ctx.state().next,mar);
  ctx.restart();
  ctx.change(mar-1-Date.now());
  assert.deepEqual((await ctx.read()).items,[]);
  assert.equal(ctx.io.mock.callCount(),2);
  ctx.change(1);
  assert.equal((await ctx.read()).refresh.calls,2);
  assert.equal(ctx.io.mock.callCount(),4);
});

test("전월에 보낸 CCTV 요청의 한도 응답이 자정을 넘더라도 새 달 사용량은 0부터 시작한다",async t=>{
  let first=true;
  const ctx=setup(t,()=>{
    if(first){first=false;ctx.change(2_000);return grantDenied()}
    return Response.json({body:{items:[]}});
  });
  ctx.change(feb-1_000-Date.now());
  assert.deepEqual((await ctx.read()).refresh,{month:"2027-02",calls:0,monthlyCap:900});
  assert.equal(ctx.io.mock.callCount(),1);
  ctx.restart();
  assert.equal((await ctx.read()).refresh.calls,2);
  assert.equal(ctx.io.mock.callCount(),3);
});

test("자정 이후 새 달 예약 저장에 실패하면 둘째 원본은 호출하지 않는다",async t=>{
  const ctx=setup(t,()=>{
    ctx.change(2_000);
    return Response.json({body:{items:[camera]}});
  });
  ctx.change(feb-1_000-Date.now());
  const put=ctx.storage.put;
  ctx.storage.put=async (name,data)=>{
    if(data.month==="2027-02")throw Error("storage unavailable");
    return put(name,data);
  };
  await assert.rejects(ctx.read(),/storage unavailable/);
  assert.equal(ctx.io.mock.callCount(),1);
  ctx.restart();
  assert.equal((await ctx.read()).refresh.calls,0);
  assert.equal(ctx.io.mock.callCount(),1);
});

test("CCTV 상태는 목록·주소를 노출하지 않고 월 경계와 두 종류의 예약 한도를 계산한다",async t=>{
  const feb=Date.parse("2027-02-01T00:00:00+09:00");
  let now=feb-1, saved;
  t.mock.method(Date,"now",()=>now);
  const upstream=t.mock.method(globalThis,"fetch",assert.fail);
  const reads=[], put=t.mock.fn(assert.fail);
  const dir=new TrafficCameraCache({storage:{get:async k=>{reads.push(k);return saved;},put}},
    {get ITS_CCTV_API_KEY(){throw Error("credential");}});
  const status=(suffix="",method="GET")=>dir.fetch(new Request("https://camera-cache/status"+suffix,{method}));
  const attempt=feb-60_000;
  const ok={status:"ok",rows:[camera],reported:17,rejected:{private:16}};
  const hold={status:"http-401",detail:"quota",retryAt:feb,rows:[]};
  saved=Object.freeze({month:"2027-01",calls:899,next:feb,attemptedAt:attempt,groups:[ok,hold]});
  const res=await status();
  assert.equal(res.headers.get("cache-control"),"private, no-store");
  assert.deepEqual(await res.json(),{cameras:{
    used:899,limit:900,allowed:900,retryAt:feb,attemptedAt:attempt,count:1,reason:"quota",
  }});
  now=feb;
  assert.deepEqual(await (await status()).json(),{cameras:{
    used:0,limit:900,allowed:32,retryAt:null,attemptedAt:attempt,count:1,reason:null,
  }});
  now=attempt+2*3600_000;
  saved={month:"2027-02",calls:31,next:now,attemptedAt:attempt,groups:[ok]};
  assert.deepEqual(await (await status()).json(),{cameras:{
    used:31,limit:900,allowed:32,retryAt:feb+24*3600_000,attemptedAt:attempt,count:0,reason:null,
  }});
  assert.equal((await status("?type=its")).status,400);
  assert.equal((await status("/")).status,400);
  assert.equal((await status("","POST")).status,400);
  assert.deepEqual(reads,["osan","osan","osan"]);
  assert.equal(put.mock.callCount(),0);
  assert.equal(upstream.mock.callCount(),0);
});

test("CCTV 운영 상태는 제공기관 거절과 연계 오류를 구분하고 내부 오류 본문을 내보내지 않는다",async t=>{
  const now=Date.parse("2027-02-02T12:00:00+09:00");
  t.mock.method(Date,"now",()=>now);
  const upstream=t.mock.method(globalThis,"fetch",assert.fail);
  let saved;
  const dir=new TrafficCameraCache({storage:{get:async()=>saved}},{});
  const read=()=>dir.fetch(new Request("https://camera-cache/status")).then(r=>r.json());
  assert.deepEqual(await read(),{cameras:{used:0,limit:900,allowed:64,attemptedAt:null,retryAt:null,count:0,reason:null}});
  for(const [status,detail,reason] of [
    ["http-401-4009","service-not-enabled","denied"],["http-401-4009","cctv-relay","unavailable"],
    ["http-429",null,"quota"],["timeout",null,"timeout"],[key,key,"unavailable"],
  ]){
    saved={month:"2027-02",calls:2,next:now+1000,attemptedAt:now,groups:[{status,detail,rows:[],raw:key}]};
    assert.deepEqual(await read(),{cameras:{used:2,limit:900,allowed:64,attemptedAt:now,retryAt:now+1000,count:0,reason}});
    // The second daily tranche is fully allocated, and a provider hold
    // extends beyond midnight. Neither condition masks the other.
    saved={...saved,calls:64,next:now+24*3600_000};
    assert.deepEqual(await read(),{cameras:{used:64,limit:900,allowed:64,attemptedAt:now,retryAt:saved.next,count:0,reason}});
    saved.next=now+1000;
    assert.equal((await read()).cameras.retryAt,now+12*3600_000);
  }
  assert.equal(upstream.mock.callCount(),0);
});
