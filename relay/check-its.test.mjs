import test from "node:test";
import assert from "node:assert/strict";
import { ItsCache } from "./src/its.ts";

const minute = 60_000;
const start = Date.parse("2027-03-01T00:01:00+09:00");
const key = "test-only-private-key";
const speed = (createdDate, roadName="시험로") => ({roadName, createdDate, speed:"30"});
const ok = items => Response.json({body:{items}});

function fixture(t, handler, prior, time=start, env={}) {
  let state=prior, now=time, retry;
  t.mock.method(Date, "now", () => now);
  const send=t.mock.method(globalThis,"fetch",handler);
  const storage={get:async()=>structuredClone(state),put:async(_,s)=>{state=structuredClone(s)}};
  env.ITS_API_KEY=key;
  let cache=new ItsCache({storage},env);
  return {
    read:async(service="traffic")=>{
      const res=await cache.fetch(new Request("https://test.invalid/?service="+service));
      retry=res.headers.get("Retry-After");
      const data=await res.json();
      assert.equal(JSON.stringify([data,state]).includes(key),false);
      assert.equal("upstream" in data,false);
      assert.equal(res.status,data.stale ? 503 : 200);
      return data;
    },
    restart:()=>{cache=new ItsCache({storage},env)},
    advance:ms=>{now+=ms},
    calls:()=>send.mock.callCount(),
    retry:()=>retry,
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

// #179 ITS provider contract, (신)교통소통정보 §3.2.2. Use local, synthetic
// responses only. The deployment has a distinct object for each service.
const march = start-minute;
const april = Date.parse("2027-04-01T00:00:00+09:00");
const prior=(calls,month="2027-03")=>({calls,month,failures:0,nextAttemptAt:0});
const limits=(traffic,events)=>({ITS_TRAFFIC_MONTHLY_LIMIT:traffic,ITS_EVENTS_MONTHLY_LIMIT:events});
const quota=(status=200)=>Response.json({response:{header:{resultCode:"4001",resultMsg:key}}},{status});

for (const [month,days] of [["2027-02",28],["2028-02",29],["2027-04",30],["2027-03",31]]) {
  test(month+" 한국 월말 마지막 예산을 열고 다음 달 첫 시도까지 기존 5분 대기를 지킨다",async t=>{
    const end=Date.parse(month+"-01T00:00:00+09:00")+days*86400000;
    const f=fixture(t,()=>ok([]),prior(899,month),end-1);
    const {refresh}=await f.read("events");
    assert.equal(refresh.pacedCap,900);
    assert.equal(refresh.upstreamCallsThisMonth,900);
    f.advance(1);
    const next=await f.read("events");
    assert.equal(next.refresh.upstreamCallsThisMonth,0);
    assert.equal(next.refresh.pacedCap,30);
    assert.equal(f.calls(),1);
    f.advance(5*minute-1);
    assert.equal((await f.read("events")).refresh.upstreamCallsThisMonth,1);
  });
}

test("31일에 승인량 8928이면 첫 슬롯부터 마지막까지 매 5분 요청을 허용한다",async t=>{
  const f=fixture(t,()=>ok([]),prior(0),march,limits("30","8928"));
  for(let i=0;i<31*288;i++) {
    const {refresh}=await f.read("events");
    assert.equal(refresh.monthlyCap,8928);
    assert.equal(refresh.upstreamCallsThisMonth,i+1);
    assert.ok(refresh.pacedCap<=8928);
    f.advance(5*minute);
  }
  assert.equal(f.calls(),8928);
});

test("소통 승인값만 바꾸면 돌발은 기본값을 유지하고 잘못된 문자열로 증액되지 않는다",async t=>{
  const env=limits("10000",undefined);
  const f=fixture(t,()=>ok([]),prior(900),april-minute,env);
  assert.equal((await f.read("events")).refresh.monthlyCap,900);
  for(const invalid of [undefined,"","   ","10000.1","1e4","+10000","-1","10,000","99999999999999999",10000]) {
    env.ITS_TRAFFIC_MONTHLY_LIMIT=invalid;
    assert.equal((await f.read()).refresh.monthlyCap,900);
  }
  assert.equal(f.calls(),0);
  env.ITS_TRAFFIC_MONTHLY_LIMIT="10000";
  const {refresh}=await f.read();
  assert.equal(refresh.monthlyCap,10000);
  assert.equal(refresh.upstreamCallsThisMonth,901);
  assert.equal(f.calls(),1);
});

test("소액·중지 설정을 존중하고 미예약 대체 포트는 차감하지 않는다",async t=>{
  const env=limits("0","2");
  const f=fixture(t,()=>new Response(null,{status:302}),prior(0),march,env);
  assert.equal((await f.read()).refresh.pacedCap,0);
  assert.equal(f.calls(),0);
  env.ITS_TRAFFIC_MONTHLY_LIMIT="1";
  assert.equal((await f.read()).refresh.upstreamCallsThisMonth,1);
  assert.equal(f.state().lastTransport,"https:9443");
  f.advance(4*60*minute);
  await f.read();
  assert.equal(f.calls(),1);
});

for(const [label,respond] of [
  ["HTTP 200",()=>quota()],
  ["HTTP 401",()=>quota(401)],
  ["XML 403",()=>new Response("<header><resultCode>4001</resultCode></header>",{status:403})],
  ["한도 안내",()=>Response.json({header:{resultCode:4009,resultMsg:"월간 API 호출 한도를 초과하였습니다."}})],
]) {
  test(label+" 월 한도 초과는 즉시 대체 포트를 중단하고 다음 한국 월까지 기다린다",async t=>{
    let sends=0;
    const f=fixture(t,()=>++sends===1?respond():ok([]),prior(12),march);
    const first=await f.read("events");
    assert.equal(first.stale,true);
    assert.equal(f.state().nextAttemptAt,april);
    assert.equal(first.refresh.upstreamCallsThisMonth,13);
    f.advance(april-march-1);
    await f.read("events");
    assert.equal(f.calls(),1);
    f.advance(1);
    const next=await f.read("events");
    assert.equal(next.stale,false);
    assert.equal(next.refresh.upstreamCallsThisMonth,1);
    assert.equal(f.calls(),2);
  });
}

test("4001 후 승인 상한 증설 시에도 누적 건수와 5분 간격을 지킨다",async t=>{
  const env=limits(undefined,"901");
  let sends=0;
  const f=fixture(t,()=>++sends===1?quota():ok([]),prior(12),march,env);
  await f.read("events");
  env.ITS_EVENTS_MONTHLY_LIMIT="900";
  await f.read("events");
  assert.equal(f.state().nextAttemptAt,april);
  env.ITS_EVENTS_MONTHLY_LIMIT="9000";
  f.advance(5*minute-1);
  await f.read("events");
  assert.equal(f.calls(),1);
  f.advance(1);
  const [a,b]=await Promise.all([f.read("events"),f.read("events")]);
  assert.deepEqual(a,b);
  assert.equal(a.refresh.upstreamCallsThisMonth,14);
  assert.equal(a.stale,false);
});

test("전월에 보낸 4001이 자정 후 도착하더라도 새 달의 호출은 막지 않는다",async t=>{
  let sent=0;
  const f=fixture(t,()=>{
    if(++sent===1){f.advance(2000);return quota(401);}
    return ok([]);
  },prior(898),april-1000);
  const first=await f.read("events");
  assert.equal(first.refresh.upstreamCallsThisMonth,0);
  f.advance(5*minute);
  assert.equal((await f.read("events")).stale,false);
  assert.equal(f.calls(),2);
});

test("일반 429와 4005 거부는 월 제한으로 오인하지 않고 기존 오류 대기를 보존한다",async t=>{
  const env=limits(undefined,"900");
  const f=fixture(t,()=>Response.json({header:{resultCode:4005}},{status:429}),prior(1),march,env);
  await f.read("events");
  assert.equal(f.state().nextAttemptAt,march+5*minute);
  f.advance(5*minute);
  await f.read("events");
  assert.equal(f.state().nextAttemptAt,march+15*minute);
  env.ITS_EVENTS_MONTHLY_LIMIT="9000";
  f.advance(6*minute);
  await f.read("events");
  assert.equal(f.calls(),2);
});

test("대체 포트 4001은 두 시도 모두 차감하고 기존 소통 관측은 10분만 유지한다",async t=>{
  let sent=0;
  const f=fixture(t,()=>[ok([speed("20270301000000")]),new Response(null,{status:503}),quota(401)][sent++],
    prior(0),march);
  assert.equal((await f.read()).count,1);
  f.advance(5*minute);
  const held=await f.read();
  assert.equal(held.ageSeconds,300);
  assert.equal(held.refresh.upstreamCallsThisMonth,3);
  assert.equal(f.state().nextAttemptAt,april);
  f.advance(5*minute);
  assert.deepEqual((await f.read()).items,[]);
  assert.equal(f.calls(),3);
});

for(const [status,delay] of [[429,"7200"],[503,new Date(start+120*minute).toUTCString()]]) {
  test("ITS "+status+" 대기는 재시작·동시 요청·과거 오류 이관 이후에도 두 포트에 적용된다",async t=>{
    let held=true;
    const f=fixture(t,()=>held ? new Response(key,{status,headers:{"Retry-After":delay}}) : ok([]),
      {...prior(1),failures:1});
    const [a,b]=await Promise.all([f.read("events"),f.read("events")]);
    assert.deepEqual(a,b);
    assert.equal(f.calls(),1);
    assert.equal(f.state().calls,2);
    assert.equal(f.state().nextAttemptAt,start+120*minute);
    f.restart();
    f.advance(120*minute-1);
    await f.read("events");
    assert.equal(f.calls(),1);
    held=false;
    f.advance(1);
    assert.equal((await f.read("events")).stale,false);
    assert.equal(f.calls(),2);
    assert.equal(f.state().nextAttemptAt,0);
    assert.equal(f.state().retryAt,undefined);
  });
}

test("대체 포트의 429는 두 건만 차감하고 짧은 대기는 지수 백오프를 줄이지 않는다",async t=>{
  let n=0;
  const f=fixture(t,()=>++n===1 ? new Response(null,{status:503}) :
    new Response(null,{status:429,headers:{"Retry-After":"30"}}),{...prior(0),failures:1});
  await f.read("events");
  assert.equal(f.calls(),2);
  assert.equal(f.state().calls,2);
  assert.equal(f.state().nextAttemptAt,start+10*minute);
  f.advance(10*minute-1);
  await f.read("events");
  assert.equal(f.calls(),2);
});

test("월 한도와 일시 대기가 겹쳐도 새 달과 승인 변경은 Retry-After를 해제하지 않는다",async t=>{
  const env=limits(undefined,"900");
  const when=april-minute;
  const f=fixture(t,()=>Response.json({header:{resultCode:4001,resultMsg:key}},
    {status:429,headers:{"Retry-After":"3600"}}),prior(4),when,env);
  await f.read("events");
  assert.equal(f.state().deniedAtLimit,900);
  assert.equal(f.state().nextAttemptAt,when+60*minute);
  env.ITS_EVENTS_MONTHLY_LIMIT="9000";
  await f.read("events");
  assert.equal(f.state().deniedAtLimit,undefined);
  f.advance(60*minute-1);
  f.restart();
  assert.equal((await f.read("events")).refresh.upstreamCallsThisMonth,0);
  assert.equal(f.calls(),1);
  f.advance(1);
  assert.equal((await f.read("events")).refresh.upstreamCallsThisMonth,1);
  assert.equal(f.state().nextAttemptAt,Date.parse("2027-05-01T00:00:00+09:00"));
});

test("대기 중에는 10분 지난 관측을 숨기고 너무 긴 지시도 하루로 제한한다",async t=>{
  let n=0;
  const f=fixture(t,()=>++n===1 ? ok([speed("20270301000100")]) :
    new Response(null,{status:503,headers:{"Retry-After":"999999999"}}));
  await f.read();
  f.advance(5*minute);
  assert.equal((await f.read()).count,1);
  assert.equal(f.state().nextAttemptAt,start+5*minute+86400_000);
  f.advance(5*minute);
  assert.equal((await f.read()).stale,true);
  assert.equal(f.calls(),2);
});

test("503 본문을 읽을 수 없어도 제공처의 대기 중에는 다른 포트에 요청하지 않는다",async t=>{
  const f=fixture(t,()=>new Response(key,{status:503,headers:{"Retry-After":"1800","Content-Length":"9000000"}}));
  await f.read();
  f.advance(30*minute-1);
  await f.read();
  assert.equal(f.calls(),1);
  assert.equal(f.state().nextAttemptAt,start+30*minute);
});

test("대체 포트에서 유효한 돌발을 받으면 재시작 후에도 성공한 주소를 먼저 쓴다",async t=>{
  const ports=[];
  const f=fixture(t,url=>{
    ports.push(new URL(url).port || "443");
    return ports.length===1 ? new Response(null,{status:502}) : ok([]);
  });
  assert.equal((await f.read("events")).stale,false);
  assert.deepEqual(ports,["9443","443"]);
  assert.equal(f.retry(),null);
  f.restart();
  f.advance(5*minute);
  assert.equal((await f.read("events")).refresh.upstreamCallsThisMonth,3);
  assert.deepEqual(ports,["9443","443","443"]);
});

test("두 연결이 모두 시간 초과면 한 포트씩 번갈아 확인하고 복구 후 선호 포트를 갱신한다",async t=>{
  const ports=[];
  const f=fixture(t,url=>{
    ports.push(new URL(url).port || "443");
    if (ports.length<4) throw new DOMException("timeout","TimeoutError");
    return ok([]);
  });
  await Promise.all(Array.from({length:80},()=>f.read("events")));
  assert.deepEqual(ports,["9443","443"]);
  assert.equal(f.retry(),"300");
  f.advance(5*minute);
  await f.read("events");
  assert.deepEqual(ports,["9443","443","9443"]);
  assert.equal(f.retry(),"600");
  f.advance(10*minute);
  assert.equal((await f.read("events")).stale,false);
  assert.equal(f.state().singleProbe,false);
  f.advance(5*minute);
  await f.read("events");
  assert.deepEqual(ports,["9443","443","9443","443","443"]);
});

test("월 중 다음 사용 가능 시각 전 503은 남은 대기를 알려 주고 포트를 바꿔도 초과하지 않는다",async t=>{
  const ports=[];
  const f=fixture(t,url=>{
    ports.push(new URL(url).port || "443");
    if (ports.length===1) throw Error("refused");
    return ok([]);
  },{calls:29,month:"2027-03",failures:0,nextAttemptAt:0});
  await f.read("events");
  const delta=Math.ceil(31*86_400_000/871)-minute;
  assert.equal(f.retry(),String(Math.ceil(delta/1000)));
  assert.equal(f.calls(),1);
  f.advance(delta-1);
  assert.equal((await f.read("events")).stale,true);
  assert.equal(f.calls(),1);
  f.advance(1);
  assert.equal((await f.read("events")).refresh.upstreamCallsThisMonth,31);
  assert.deepEqual(ports,["9443","443"]);
});

for (const [label,body] of [
  ["누락된 총계",{items:null}],["비어 있는 총계",{totalCount:null}],
  ["널 목록",{totalCount:1,items:null}],["빈 배열",{totalCount:"1",items:[]}],
  ["비어 있는 하위 목록",{totalCount:4,items:{item:null}}],["중첩 배열",{items:[[]]}],
]) test("돌발 "+label+" 응답으로 기존 통제 정보를 지우지 않는다",async t=>{
  let step=0;
  const f=fixture(t,()=>++step===1 ? ok([{message:"통제"}]) : Response.json({body}));
  const first=await f.read("events");
  f.advance(5*minute);
  const second=await f.read("events");
  assert.deepEqual(first.items,second.items);
  assert.equal(second.observedAt,first.observedAt);
  assert.ok(second.lastRefreshError);
});
test("제공자가 명시한 0건과 확인 건수가 양수인 빈 목록을 구별한다",async t=>{
  const f=fixture(t,()=>Response.json({body:{items:null,totalCount:"0"}}));
  const sample=await f.read("events");
  assert.equal(sample.stale,false);
  assert.equal(sample.count,0);
});
test("손상된 당월 카운터로는 요청하지 않고 다음 달에는 정상화한다",async t=>{
  const f=fixture(t,()=>ok([]),{month:"2027-03",failures:0,nextAttemptAt:0});
  assert.ok((await f.read("events")).stale);
  assert.equal(f.retry(),"86400");
  assert.equal(f.calls(),0);
  f.advance(31*86_400_000);
  assert.equal((await f.read("events")).refresh.upstreamCallsThisMonth,1);
});

test("크기 제한을 초과하는 성공 응답은 본문 처리와 추가 포트 요청을 중단한다",async t=>{
  const f=fixture(t,()=>Response.json({body:{items:[]}},{headers:{"Content-Length":"9000000"}}));
  assert.ok((await f.read("events")).stale);
  assert.equal(f.calls(),1);
});

test("운영 조회는 실제 원본 조회와 구분하며 대기·오류·원본 시각만 반환한다",async t=>{
  const storage={get:async()=>({
    month:"2027-03",calls:30,failures:1,nextAttemptAt:0,lastAttemptAt:start-8*minute,
    lastSuccessAt:start-18*minute,lastError:"https:9443 timeout "+key,
    snapshot:{fetchedAt:new Date(start-18*minute).toISOString(),upstream:{body:{items:[speed("20270228234300","숨긴 이름")]}},count:1}
  }),put:()=>assert.fail("write")};
  t.mock.method(globalThis,"fetch",()=>assert.fail("provider"));
  t.mock.method(Date,"now",()=>start);
  const cache=new ItsCache({storage},{ITS_API_KEY:key});
  for (const target of ["traffic","events"]){
    const res=await cache.fetch(new Request("https://test.invalid/status?service="+target));
    const item=await res.json();
    assert.equal(res.status,200);
    assert.equal(item.reason,"timeout");
    assert.equal(item.blocked,"pacing");
    assert.equal(item.used,30);
    assert.equal(item.allowed,30);
    assert.equal(item.successAt,start-18*minute);
    assert.equal(item.observedAt,null);
    assert.ok(item.retryAt>start);
    assert.ok(!JSON.stringify(item).includes(key));
    assert.doesNotMatch(JSON.stringify(item),/숨긴|upstream|body|https/);
  }
});

test("월 배정이 단 한 번이면 남은 대기 시간을 활용하되 다음 배정분과 겹치지 않는다",async t=>{
  const waits=[], ports=[];
  t.mock.method(AbortSignal,"timeout",ms=>{waits.push(ms);return new AbortController().signal;});
  const f=fixture(t,url=>{
    ports.push(new URL(url).port||"443");
    f.advance(9000);
    if(ports.length===1) return new Response(null,{status:502});
    return ok([]);
  },{calls:29,month:"2027-03",failures:0,nextAttemptAt:0});
  assert.equal((await f.read("events")).refresh.upstreamCallsThisMonth,30);
  assert.deepEqual(waits,[11000]);
  assert.equal(f.calls(),1);
  f.advance(52*minute);
  assert.equal((await f.read("events")).stale,false);
  assert.deepEqual(ports,["9443","443"]);
  assert.deepEqual(waits,[11000,11000]);
});

test("두 포트를 쓸 수 있으면 각 6초, 연결 복구 단일 탐색에는 11초만 쓴다",async t=>{
  const waits=[];
  t.mock.method(AbortSignal,"timeout",ms=>{waits.push(ms);return new AbortController().signal;});
  const f=fixture(t,()=>{throw new DOMException("timeout","TimeoutError");});
  await f.read("events");
  f.advance(5*minute);
  await f.read("events");
  assert.deepEqual(waits,[6000,6000,11000]);
});
