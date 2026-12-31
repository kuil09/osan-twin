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
