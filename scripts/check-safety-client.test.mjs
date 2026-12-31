// Server and browser contract. No provider access.
import { registerHooks } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";

const root=new URL("../src/",import.meta.url);
registerHooks({
  resolve(name,ctx,next) {
    if(ctx.parentURL?.startsWith(root.href) && (name.startsWith("@/") || name.startsWith("."))){
      const url=name.startsWith("@/")?new URL(name.slice(2),root):new URL(name,ctx.parentURL);
      return next(url.href+".ts",ctx);
    }
    return next(name,ctx);
  },
});
const {safetyPage,SAFETY_SOURCE,SAFETY_BOARD,FEED_WINDOW}=await import("../src/lib/live/safety-messages.ts");
const {GET}=await import("../src/app/api/safety/route.ts");
const {safetyEndpoint}=await import("../src/lib/live/safety-relay.ts");
const msg={id:"500",region:"경기도 오산시, 경기도 평택시",createdAt:"2027-01-01T02:03:01+09:00",
           level:"안전안내",category:"기타",message:"  모의\n원문 <예시>  "};
const data={source:SAFETY_SOURCE,url:SAFETY_BOARD,partial:true,unavailable:false,
            fetchedAt:"2026-12-31T17:04:00.000Z",messages:[msg]};
const now=Date.parse(data.fetchedAt);
const read=(query="")=>GET(new Request("https://example.invalid/api/safety"+query));

test("시각·지역·출처·제한 명시가 빠지면 빈 결과와 구별하고 원문과 줄바꿈을 그대로 보존한다",()=>{
  assert.deepEqual(safetyPage(data,now),data);
  assert.deepEqual(safetyPage({...data,messages:[]},now).messages,[]);
  for(const invalid of [null,{},[],{...data,url:"https://fake.invalid"},{...data,source:"기타"},
    {...data,unavailable:true},{...data,partial:false},{...data,messages:[msg,msg]},
    {...data,messages:Array.from({length:101},(_,i)=>({...msg,id:String(i)}))},
    {...data,fetchedAt:"2027-02-30T17:04:00.000Z"},{...data,fetchedAt:msg.createdAt}]) {
    assert.equal(safetyPage(invalid,now),null);
  }
  for (const edit of [{region:"오산시청"},{region:"서울특별시 오산시"},{region:"경기도 오산시 중앙동"},
    {region:"경기도 전역"},{region:"경기도 오산면"},{createdAt:"2027-01-01T02:04:01+09:00"},
    {createdAt:"2027-01-01T02:03:00"},{message:" "},{message:"가".repeat(4001)},{id:"NaN"},
    {createdAt:"2026-12-31T17:03:59Z"},{level:""},{category:false}]) {
    assert.equal(safetyPage({...data,messages:[{...msg,...edit}]},now),null);
  }
});

test("수신지역이 일치해도 생성한 지 24시간이 지난 문자와 6분 지난 조회 결과를 거른다",()=>{
  const prior={...msg,id:"2",region:"오산시 전역",createdAt:"2026-12-31T02:04:01+09:00"};
  const two={...data,messages:[prior,msg]};
  assert.deepEqual(safetyPage(two,now+999).messages,[msg,prior]);
  assert.deepEqual(safetyPage(two,now+1000).messages,[msg]);
  assert.equal(safetyPage(two,now-1),null);
  assert.equal(safetyPage(two,now+FEED_WINDOW),null);
});

function configure(t,host,response) {
  const before={...process.env};
  let count=0;
  t.after(()=>{for(const key of ["DATA_PROXY_BASE","OSAN_SAFETY_RELAY_ENABLED","SAFEKOREA_API_KEY"]){
    if(before[key]===undefined)delete process.env[key];else process.env[key]=before[key];
  }});
  process.env.DATA_PROXY_BASE=host;
  process.env.OSAN_SAFETY_RELAY_ENABLED="true";
  t.mock.method(Date,"now",()=>now);
  t.mock.method(globalThis,"fetch",async (url,init)=>{
    count++;
    assert.equal(url,host+"/safekorea/sms");
    assert.equal(init.redirect,"error");
    assert.equal(init.cache,"no-store");
    assert.ok(init.signal instanceof AbortSignal);
    return response();
  });
  return ()=>count;
}

test("승인된 중계의 명시적 활성화가 없으면 비활성이고 임의 지역·좌표를 받지 않는다",async t=>{
  const count=configure(t,"https://relay.invalid",()=>Response.json(data));
  process.env.SAFEKOREA_API_KEY="test-only";
  for(const flag of ["","1","false","TRUE"]) {
    process.env.OSAN_SAFETY_RELAY_ENABLED=flag;
    assert.equal(safetyEndpoint(),"");
    assert.equal((await read()).status,503);
  }
  process.env.OSAN_SAFETY_RELAY_ENABLED="true";
  assert.equal((await read("?lat=1")).status,400);
  for(const host of ["","https://name@relay.invalid","http://relay.invalid","https://relay.invalid/path","https://relay.invalid?query"]) {
    process.env.DATA_PROXY_BASE=host;
    assert.equal((await read()).status,503);
  }
  assert.equal(count(),0);
});

test("동시 조회를 한 번으로 합치고 45초 캐시 사이에도 24시간 경과 문자가 사라진다",async t=>{
  const testPayload={...data,messages:[{...msg,createdAt:"2026-12-31T02:04:02+09:00",extra:"secret"}],plus:123};
  const count=configure(t,"https://cache.invalid",()=>Response.json(testPayload));
  for (const reply of await Promise.all(Array.from({length:24},()=>read()))) {
    assert.equal(reply.status,200);
    assert.equal(reply.headers.get("cache-control"),"no-store");
    const page=await reply.json();
    assert.equal(page.plus,undefined);
    assert.equal(page.messages[0].extra,undefined);
    assert.equal(page.messages[0].message,msg.message);
  }
  Date.now.mock.mockImplementation(()=>now+2000);
  assert.deepEqual((await (await read()).json()).messages,[]);
  assert.equal(count(),1);
  Date.now.mock.mockImplementation(()=>now+45_000);
  assert.equal((await read()).status,200);
  assert.equal(count(),2);
});

test("오류·상한·잘못된 자료를 45초간 재요청하지 않으며 원본 오류 본문은 내보내지 않는다",async t=>{
  const handlers=[
    ()=>new Response("private",{status:429}),()=>new Response("private",{status:503}),
    ()=>{throw new Error("private")},()=>new Response("private"),()=>Response.json({...data,partial:false}),
    ()=>Response.json(data,{headers:{"content-length":"1048577"}}),
    ()=>Response.json({...data,long:"x".repeat(1048577)}),
  ];
  for (const [idx,response] of handlers.entries()) await t.test(String(idx),async sub=>{
    const count=configure(sub,"https://t"+idx+".invalid",response);
    for (let i=0;i<2;i++) {
      const res=await read();
      assert.equal(res.status,503);
      const body=await res.json();
      assert.equal(body.unavailable,true);
      assert.equal(body.fetchedAt,null);
      assert.equal(body.url,SAFETY_BOARD);
      assert.ok(!JSON.stringify(body).includes("private"));
    }
    assert.equal(count(),1);
  });
});
