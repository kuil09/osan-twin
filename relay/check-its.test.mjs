import test from "node:test";
import assert from "node:assert/strict";
import { ItsCache } from "./src/its.ts";

const minute = 60_000;
const start = Date.parse("2027-03-01T00:01:00+09:00");
const key = "test-only-private-key";
const speed = (createdDate, roadName="시험로") => ({roadName, createdDate, speed:"30"});
const ok = items => Response.json({body:{items}});

function fixture(t, handler, prior, time=start) {
  let state=prior, now=time;
  t.mock.method(Date, "now", () => now);
  const send=t.mock.method(globalThis,"fetch",handler);
  const storage={get:async()=>structuredClone(state),put:async(_,s)=>{state=structuredClone(s)}};
  const cache=new ItsCache({storage},{ITS_API_KEY:key});
  return {
    read:async(service="traffic")=>{
      const res=await cache.fetch(new Request("https://test.invalid/?service="+service));
      const data=await res.json();
      assert.equal(JSON.stringify([data,state]).includes(key),false);
      assert.equal("upstream" in data,false);
      assert.equal(res.status,data.stale ? 503 : 200);
      return data;
    },
    advance:ms=>{now+=ms},
    calls:()=>send.mock.callCount(),
    state:()=>structuredClone(state),
  };
}

test("관측 10분 경계, KST 월 경계·불가능한 날짜·미래행, 5분 동시 요청과 실패",async t=>{
  let attempt=0;
  const f=fixture(t,()=>++attempt===1 ? ok([
    speed("20270228235100"), speed("20270229000000"), speed("20270228240000"),
    speed("20270301000101"), speed(undefined), speed("20270301000000"),
    speed("20270301000100","시험로2"),
  ]) : new Response(null,{status:503}));
  const [a,b]=await Promise.all([f.read(),f.read()]);
  assert.deepEqual(a,b);
  assert.equal(f.calls(),1);
  assert.equal(a.observedAt,new Date(start-minute).toISOString());
  assert.equal(a.fetchedAt,new Date(start).toISOString());
  assert.equal(a.ageSeconds,60);
  assert.equal(a.count,2);
  f.advance(5*minute-1);
  await f.read();
  assert.equal(f.calls(),1);
  f.advance(1);
  assert.equal((await f.read()).count,2);
  assert.equal(f.calls(),3);
  f.advance(4*minute);
  assert.deepEqual((await f.read()).items,[speed("20270301000100","시험로2")]);
  assert.equal(f.calls(),3);
  f.advance(minute);
  const expired=await f.read();
  assert.equal(expired.stale,true);
  assert.deepEqual(expired.items,[]);
  assert.equal(f.calls(),5);
  f.advance(5*minute);
  await f.read();
  assert.equal(f.calls(),5);
});

test("돌발은 확인 시각, 빈 목록은 해제, 누락된 응답으로 해제하지 않음",async t=>{
  let n=0;
  const f=fixture(t,()=>[ok([{message:"통제"}]),Response.json({body:{}}),ok([])][n++]);
  const a=await f.read("events");
  assert.equal(a.fetchedAt,a.observedAt);
  f.advance(5*minute);
  assert.deepEqual((await f.read("events")).items,a.items);
  f.advance(5*minute);
  const clear=await f.read("events");
  assert.equal(clear.count,0);
  assert.equal(clear.stale,false);
});

test("기존 사용량을 보존하며 월초 마지막 1회와 월 중간 한도 적용",async t=>{
  const f=fixture(t,()=>new Response(null,{status:302,headers:{Location:"https://test.invalid/"+key}}),
    {calls:29,month:"2027-03",failures:0,nextAttemptAt:0});
  const a=await f.read();
  assert.equal(a.refresh.upstreamCallsThisMonth,30);
  assert.equal(a.refresh.pacedCap,30);
  f.advance(6*minute);
  await f.read();
  assert.equal(f.calls(),1);
  f.advance(15.5*86400000-7*minute);
  const b=await f.read();
  assert.equal(b.refresh.pacedCap,465);
  assert.equal(b.refresh.upstreamCallsThisMonth,32);
});

test("기존 900회 한도 및 KST 월 전환, 만료 스냅샷 비노출",async t=>{
  const f=fixture(t,()=>ok([speed("20270301000000")]),{
    calls:900,month:"2027-02",failures:0,nextAttemptAt:0,
    snapshot:{fetchedAt:new Date(start-20*minute).toISOString(),upstream:{body:{items:[speed("20270228234100")]}}},
  },start-2*minute);
  assert.equal((await f.read()).stale,true);
  assert.equal(f.calls(),0);
  f.advance(minute);
  const next=await f.read();
  assert.equal(next.refresh.upstreamCallsThisMonth,1);
  assert.equal(next.count,1);
});

test("KST 자정에 포트별 예산 분리, stale 및 미래 관측은 반환하지 않음",async t=>{
  let n=0;
  const f=fixture(t,()=>{
    if(n++===0) {
      f.advance(1000);
      return new Response(null,{status:302});
    }
    return Response.json({stale:true,body:{items:[speed("20270301000000")]}});
  },{calls:897,month:"2027-02",failures:0,nextAttemptAt:0},start-minute-1000);
  const a=await f.read();
  assert.equal(f.calls(),2);
  assert.equal(a.refresh.month,"2027-03");
  assert.equal(a.refresh.upstreamCallsThisMonth,1);
  assert.deepEqual(a.items,[]);
  assert.equal(a.observedAt,null);
});

function legacy(error = "upstream redirect 302", overrides = {}) {
  return {month:"2027-03",calls:6,lastAttemptAt:start,failures:5,
    nextAttemptAt:start+360*minute,lastError:error,...overrides};
}

test("이전 302의 6시간 대기를 완료 60분으로 이관하고 동시 요청은 한 번만 차감",async t=>{
  const f=fixture(t,()=>ok([speed("20270301010100")]),legacy());
  f.advance(60*minute-1);
  assert.equal((await f.read()).stale,true);
  assert.equal(f.calls(),0);
  assert.equal(f.state().nextAttemptAt,start+60*minute);
  f.advance(1);
  const [a,b]=await Promise.all([f.read(),f.read()]);
  assert.deepEqual(a,b);
  assert.equal(f.calls(),1);
  assert.equal(a.refresh.upstreamCallsThisMonth,7);
  assert.equal(a.count,1);
  assert.equal(f.state().nextAttemptAt,0);
  assert.equal(f.state().failures,0);
  f.advance(5*minute-1);
  await f.read();
  assert.equal(f.calls(),1);
});

test("이전 2포트 전송 오류는 지연된 완료 시각도 유지하고 4번째 실패는 새 정책대로 40분 대기",async t=>{
  const before=legacy("https:9443 HTTP 503; https:443 timeout",{
    failures:3,nextAttemptAt:start+240*minute+3_000,
  });
  const f=fixture(t,()=>new Response(null,{status:503}),before);
  f.advance(60*minute+2999);
  await f.read("events");
  assert.equal(f.calls(),0);
  assert.equal(f.state().lastAttemptAt,start);
  f.advance(1);
  await f.read("events");
  assert.equal(f.calls(),2);
  assert.equal(f.state().calls,8);
  assert.equal(f.state().failures,4);
  const deadline=start+100*minute+3000;
  assert.equal(f.state().nextAttemptAt,deadline);
  f.advance(40*minute-1);
  await f.read("events");
  assert.equal(f.calls(),2);
  assert.equal(f.state().nextAttemptAt,deadline);
});

for (const [name,prior] of [
  ["429",legacy("upstream error HTTP 429")],
  ["복합 429",legacy("https:9443 HTTP 302; https:443 HTTP 429")],
  ["불명 상태",legacy("unrecognized")],
  ["신규 대기",legacy("https:9443 HTTP 503",{nextAttemptAt:start+60*minute+2_000})],
  ["누락된 시도 시각",legacy(undefined,{lastAttemptAt:undefined})],
  ["시도 전 완료",legacy(undefined,{nextAttemptAt:start+360*minute-1})],
  ["미래 시도",legacy(undefined,{lastAttemptAt:start+90*minute,nextAttemptAt:0})],
]) {
  test("이관 제외 · "+name,async t=>{
    const f=fixture(t,()=>ok([]),prior);
    f.advance(60*minute);
    await f.read("events");
    assert.equal(f.calls(),0);
    assert.deepEqual(f.state(),prior);
  });
}

test("기존 대기 만료 시에도 일할 한도와 월 사용량을 보존한다",async t=>{
  const f=fixture(t,()=>ok([]),legacy("upstream timeout",{
    failures:2,nextAttemptAt:start+120*minute,calls:31,
  }));
  f.advance(60*minute);
  const result=await f.read("events");
  assert.equal(result.refresh.pacedCap,31);
  assert.equal(result.refresh.upstreamCallsThisMonth,31);
  assert.equal(f.calls(),0);
  assert.equal(f.state().nextAttemptAt,start+60*minute);
  assert.equal(f.state().lastAttemptAt,start);
});
