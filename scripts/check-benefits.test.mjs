// node --experimental-strip-types --test scripts/check-benefits.test.mjs
import {registerHooks} from "node:module";
import {test} from "node:test";
import assert from "node:assert/strict";
const src=new URL("../src/",import.meta.url);
registerHooks({
  resolve(id,ctx,next){
    if(!ctx.parentURL?.startsWith(src.href)||!(id.startsWith("@/")||id.startsWith(".")))return next(id,ctx);
    const url=id.startsWith("@/")?new URL(id.slice(2),src):new URL(id,ctx.parentURL);
    if(id.endsWith(".json")) return {url:url.href,importAttributes:{type:"json"},shortCircuit:true};
    return next(url.href+".ts",ctx);
  },
});
const {benefits,benefitsCheckedOn}=await import("../src/lib/benefits.ts");
const {benefitUpdate,feedTtl}=await import("../src/lib/live/benefits.ts");
const {GET}=await import("../src/app/api/benefits/route.ts");
const reply=(id,more={})=>({matchCount:1,data:[{
  서비스ID:id,수정일시:"2026-12-21",신청기한:"상시 신청",구비서류:"1. 증명서\r\n2. 확인서<br/>  ○ 증명서\n 해당 없음",...more,
}]});

test("혜택별 안내와 공식 링크가 일치하고 산후조리비 출생연도 제한을 유지한다",()=>{
  assert.equal(benefitsCheckedOn,"2027-01-01");
  assert.equal(new Set(benefits.map(b=>b.id)).size,9);
  for(const b of benefits){
    const u=new URL(b.url);
    assert.ok(["https://www.gov.kr","https://plus.gov.kr"].includes(u.origin));
    assert.ok(u.pathname.endsWith("/"+b.id)||u.searchParams.get("svcId")===b.id);
    assert.ok(b.support && b.method && b.deadline && b.target);
    if(b.action)assert.equal(new URL(b.action.url).protocol,"https:");
  }
  const post=benefits.find(b=>b.id==="641000000137");
  assert.match(post.target+post.deadline,/2026년/);
  assert.match(post.target+post.deadline,/2027년/);
});

test("서비스 ID·일자와 단건 응답을 확인한 뒤 공개 서류만 남긴다",()=>{
  const id=benefits[0].id;
  assert.deepEqual(benefitUpdate(id,reply(id)),{id,updated:"2026-12-21",documents:["증명서","확인서"]});
  for(const invalid of [reply("other"),reply(id,{수정일시:"2026-02-29"}),{...reply(id),matchCount:2},{},null])
    assert.throws(()=>benefitUpdate(id,invalid));
  const extra=benefitUpdate(id,reply(id,{구비서류:"미제출 시 담당자에게 문의 010-0000-0000\r\n<br>https://example.invalid/\n<script>",신청기한:"접수일로부터 1개월"}));
  assert.deepEqual(extra.documents,[]);
  assert.equal(extra.deadline,"접수일로부터 1개월");
  assert.equal(feedTtl({checkedAt:"2025-11-11T00:00:00.000Z",partial:false}),0);
});

test("사용자별 조건을 받지 않고 요청을 합치며 장애가 난 제도만 기본 안내를 쓴다",async()=>{
  const url="https://example.invalid/api/benefits";
  const original=global.fetch,old=process.env.ODCLOUD_SERVICE_KEY;
  delete process.env.ODCLOUD_SERVICE_KEY;
  const ids=[];
  let busy=0,peak=0;
  global.fetch=async(url,options)=>{
    assert.equal(url.origin+url.pathname,"https://api.odcloud.kr/api/gov24/v3/serviceDetail");
    assert.equal(options.headers.Authorization,"Infuser local/mock");
    assert.equal(options.redirect,"error");
    assert.ok(!url.href.includes("local"));
    const id=url.searchParams.get("cond[서비스ID::EQ]");
    ids.push(id);
    busy++; peak=Math.max(peak,busy);
    await new Promise(resolve=>setImmediate(resolve));busy--;
    if(id===benefits[2].id)return new Response("private", {status:503});
    return Response.json(reply(id,{민감:"not-public"}));
  };
  try {
    const read=()=>GET(new Request(url));
    const blank=await read();
    assert.deepEqual(await blank.json(),{items:[],partial:true,checkedAt:null});
    process.env.ODCLOUD_SERVICE_KEY="local%2Fmock";
    assert.equal((await GET(new Request(url+"?id=1"))).status,400);
    assert.equal(ids.length,0);
    const [first,other]=await Promise.all([read(),read()]);
    assert.equal(peak,3);
    const data=await first.json();
    assert.equal(data.items.length,benefits.length-1);
    assert.equal(data.partial,true);
    assert.deepEqual(data,await other.json());
    assert.deepEqual(data,await (await read()).json());
    assert.deepEqual(ids,benefits.map(b=>b.id));
    assert.doesNotMatch(JSON.stringify(data),/local|not-public|private/);
    assert.match(first.headers.get("CDN-Cache-Control"),/s-maxage=\d+,/);
    assert.ok(Number(first.headers.get("CDN-Cache-Control").match(/s-maxage=(\d+)/)[1])<=300);
  }finally{
    global.fetch=original;
    if(old===undefined)delete process.env.ODCLOUD_SERVICE_KEY;else process.env.ODCLOUD_SERVICE_KEY=old;
  }
});

test("정부24 부가 안내의 CDN 기한은 한국 자정과 원본 수명 중 빠른 쪽까지다",t=>{
  const now=Date.parse("2027-01-02T23:59:30+09:00");
  t.mock.timers.enable({apis:["Date"],now});
  const feed={checkedAt:new Date(now).toISOString(),items:[{}],partial:false};
  assert.equal(feedTtl(feed),30);
  assert.equal(feedTtl({...feed,validUntil:now+10_300}),10);
  assert.equal(feedTtl({...feed,validUntil:now}),0);
  assert.equal(feedTtl({items:[],checkedAt:null,partial:true,validUntil:now+29_000}),29);
  assert.equal(feedTtl({...feed,partial:true}),30);
  assert.equal(feedTtl({items:[],checkedAt:null,partial:true}),30);
  assert.equal(feedTtl({...feed,checkedAt:"invalid"}),0);
  assert.equal(feedTtl({...feed,checkedAt:new Date(now+1000).toISOString()}),0);
  t.mock.timers.tick(30000);
  assert.equal(feedTtl(feed),0);
  assert.equal(feedTtl({...feed,checkedAt:new Date(now+30000).toISOString()}),43200);
});
