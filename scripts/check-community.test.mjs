// node --experimental-strip-types --test scripts/check-community.test.mjs
import { test, after } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync } from "node:fs";

// Force an isolated, ephemeral local database. No .pglite directory, keys,
// live visitors, external connections or deployment configuration.
delete process.env.DATABASE_URL;
delete process.env.OSAN_ENABLE_COMMUNITY;
delete process.env.OSAN_REVIEW_TOKEN;
process.env.NODE_ENV="development";
const read=path=>readFileSync(new URL("../"+path,import.meta.url),"utf8");
const db=new PGlite();
globalThis.dbLocal=Promise.resolve(db);
after(async()=>{await db.close();delete globalThis.dbLocal});
await db.exec(read("migrations/001_reports.sql"));
const src=new URL("../src/",import.meta.url);
registerHooks({resolve(id,context,next){
  if(!context.parentURL?.startsWith(src.href)) return next(id,context);
  if(context.parentURL.endsWith("?disabled") && id==="@/lib/community-mode")
    return {url:"data:text/javascript,export const communityEnabled=false",shortCircuit:true};
  if(id==="next/server") return next("next/server.js",context);
  if(id.startsWith("@/")||id.startsWith(".")){
    const url=id.startsWith("@/")?new URL(id.slice(2),src):new URL(id,context.parentURL);
    if(id.endsWith(".json"))return {url:url.href,importAttributes:{type:"json"},shortCircuit:true};
    return next(url.href+".ts",context);
  }
  return next(id,context);
}});
const posts=await import("../src/app/api/posts/route.ts");
const reports=await import("../src/app/api/reports/route.ts");
const {publicShop,shopIds,proposal:cleanProposal}=await import("../src/lib/community-policy.ts");
const {sqlTransaction}=await import("../src/lib/db.ts");
const shops=JSON.parse(read("src/lib/nearby-shops.json"));
const origin="http://localhost:3000";
const req=(payload,visitor=crypto.randomUUID(),headers={},method="POST")=>new Request(origin+"/api/local-test",{
  method, headers:{origin,"content-type":"application/json",cookie:"osan_visitor="+visitor,...headers},
  body:typeof payload==="string"?payload:JSON.stringify(payload),
});
const place_id=shops[0].id;
const proposal={place_id,body:"주말에는 오후에 문을 열어요."};
const report={target_id:place_id,kind:"closed"};
const list=async(search="")=>(await posts.GET(new Request(origin+"/api/posts"+search))).json();

test("비활성 경로에서 등록·검토를 거부하고 공개 목록을 비운다",async()=>{
  const offPosts=await import("../src/app/api/posts/route.ts?disabled");
  const offReports=await import("../src/app/api/reports/route.ts?disabled");
  assert.equal((await offPosts.POST(req(proposal))).status,503);
  assert.equal((await offReports.POST(req(report))).status,503);
  assert.equal((await offPosts.PATCH(req({},undefined,{},"PATCH"))).status,403);
  assert.deepEqual((await (await offPosts.GET(new Request(origin+"/api/posts"))).json()).posts,[]);
  assert.deepEqual((await (await offReports.GET()).json()).reports,[]);
});

test("가게 목록에 있는 지점만 허용하고 같은 건물의 다른 상가와 공공시설은 제외한다",()=>{
  const excluded=new Set(["pl-001","pl-002","pl-003","pl-004","pl-005"]);
  const pilot=JSON.parse(read("data/places.json")).items.filter(row=>!excluded.has(row.id));
  assert.equal(pilot.length,21);
  assert.deepEqual(new Set(shopIds),new Set([...pilot,...shops].map(row=>row.id)));
  for (const row of shops) {
    assert.deepEqual(publicShop(row.id),{id:row.id,name:row.name,lat:row.lat,lon:row.lon});
  }
  assert.equal(publicShop("shop-MA010120220811779539")?.name,"다비치안경 오산역2호점");
  assert.equal(publicShop("shop-MA0101202508A0024648"),undefined); // 대원로 5 보청기점
  assert.equal(publicShop("shop-MA0101202410A0096460"),undefined); // 대원로 8-3 한의원
  for(const id of excluded)assert.equal(publicShop(id),undefined);
});

test("공개 가게만 받으며 행정기관, 임의 식별자, 본문 속 개인정보를 저장하지 않는다",async()=>{
  assert.equal(cleanProposal("오늘만 무료로 1개 더 드립니다."),"오늘만 무료로 1개 더 드립니다.");
  assert.equal(cleanProposal("가상로12번길 34-1"),null);
  assert.ok(publicShop("pl-006"));
  for(const id of ["pl-001","pl-002","pl-004",123,null,"unknown"]){
    assert.equal((await reports.POST(req({...report,target_id:id}))).status,400);
    assert.equal((await posts.POST(req({...proposal,place_id:id}))).status,400);
  }
  for(const key of ["address","lat","lon","place_name","target_type","note","status"]){
    for(const [route,body] of [[posts,proposal],[reports,report]])
      assert.equal((await route.POST(req({...body,[key]:"입력"}))).status,400);
  }
  for(const body of [null,false,{},0,"", "글".repeat(201),"테스트@example.invalid","000-0000-0000","가상로 13","https://example.invalid"]){
    assert.equal((await posts.POST(req({...proposal,body}))).status,400);
  }
  assert.equal((await db.query("select * from owner_posts")).rows.length,0);
  assert.equal((await db.query("select * from reports")).rows.length,0);
});

test("동일 출처·JSON 형식·실제 수신 바이트 한도와 검토 형식을 검사한다",async()=>{
  for(const route of [reports.POST,posts.POST,posts.PATCH]){
    const send=(payload,headers)=>route(req(payload,undefined,headers,route===posts.PATCH?"PATCH":"POST"));
    assert.equal((await send({}, {origin:"https://example.invalid"})).status,403);
    const local={origin:"http://127.0.0.1:3000",host:"127.0.0.1:3000","sec-fetch-site":"same-origin"};
    assert.equal((await send({},local)).status,400);
    assert.equal((await send({},{...local,host:"localhost:3000"})).status,403);
    assert.equal((await send({},{...local,origin:"http://127.0.0.1:4000"})).status,403);
    assert.equal((await send({}, {"sec-fetch-site":"cross-site"})).status,403);
    assert.equal((await send({}, {"content-type":"text/plain"})).status,415);
    assert.equal((await send({}, {"content-length":"3000"})).status,413);
    assert.equal((await send({text:"가".repeat(700)})).status,413);
    for(const value of ["{",[],null,42,false,{"kind":"other"}])assert.equal((await send(value)).status,400);
  }
});

test("동시 소식 제안은 중복 없이 검토 대기하고 같은 가게의 쿠키별 우회도 제한한다",async()=>{
  const results=await Promise.all([posts.POST(req(proposal)),posts.POST(req({...proposal,body:"  주말에는   오후에 문을 열어요. "}))]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  const {id,status}=await results.find(r=>r.ok).json();
  assert.equal(status,"pending");
  assert.deepEqual((await list()).posts,[]);
  const pending=(await list("?review=1")).posts;
  assert.equal(pending[0].place_name,shops[0].name);
  assert.ok(!("author" in pending[0]));
  const review=()=>posts.PATCH(req({id,status:"published"},undefined,{},"PATCH"));
  assert.equal((await review()).status,200);
  assert.equal((await review()).status,404);
  assert.equal((await list("?placeId="+place_id)).posts.length,1);
  assert.equal((await list("?placeId=pl-006")).posts.length,0);
  for (const body of ["둘째 소식","셋째 소식"])assert.equal((await posts.POST(req({place_id,body}))).status,200);
  assert.equal((await posts.POST(req({place_id,body:"넷째 소식"}))).status,429);
});

test("가게 좌표만 저장하며 중복 투표와 신고, 숨김 이후의 변경을 거부한다",async()=>{
  const result=await Promise.all([reports.POST(req(report)),reports.POST(req(report))]);
  assert.deepEqual(result.map(r=>r.status).sort(),[200,409]);
  const {id:report_id}=await result.find(r=>r.ok).json();
  const visible=(await (await reports.GET()).json()).reports[0];
  assert.deepEqual([visible.lat,visible.lon],[shops[0].lat,shops[0].lon]);
  assert.ok(!("reporter" in visible));
  const who=crypto.randomUUID();
  const vote={report_id,vote:"yes"},flag={report_id,flag:true};
  for(const bad of [{...vote,flag:true},{report_id,vote:"other"},{report_id,flag:"true"}])assert.equal((await reports.POST(req(bad))).status,400);
  assert.equal((await (await reports.POST(req(vote,who))).json()).report.yes_count,1);
  assert.equal((await reports.POST(req(vote,who))).status,409);
  assert.equal((await reports.POST(req(flag,who))).status,200);
  assert.equal((await reports.POST(req(flag,who))).status,409);
  await Promise.all([reports.POST(req(flag)),reports.POST(req(flag))]);
  assert.deepEqual((await (await reports.GET()).json()).reports,[]);
  for(const value of [vote,flag])assert.equal((await reports.POST(req(value))).status,404);
  assert.equal((await reports.POST(req(report))).status,409);
});

test("만료된 제보에 의견이나 신고를 추가하지 않고 해당 가게 재제보는 허용한다",async()=>{
  const payload={kind:"construction",target_id:"pl-006"};
  const {id:report_id}=await (await reports.POST(req(payload))).json();
  await db.query("update reports set expires_at=now()-interval '1 minute' where id=$1",[report_id]);
  for(const input of [{report_id,vote:"no"},{report_id,flag:true}])assert.equal((await reports.POST(req(input))).status,404);
  assert.equal((await reports.POST(req(payload))).status,200);
});

test("동일 방문자의 다른 가게 제보와 제안에도 시간당 한도를 적용한다",async()=>{
  const visitor=crypto.randomUUID();
  for(let i=1;i<=6;i++) {
    const shop=shops[i].id;
    assert.equal((await reports.POST(req({...report,target_id:shop},visitor))).status,i<=5?200:429);
    assert.equal((await posts.POST(req({...proposal,place_id:shop},visitor))).status,i<=3?200:429);
  }
});

test("검토에서 반려한 제안은 공개하지 않고 재승인도 거부한다",async()=>{
  const shop=shops[9].id;
  const {id}=await (await posts.POST(req({...proposal,place_id:shop}))).json();
  assert.equal((await posts.PATCH(req({id,status:"rejected"},undefined,{},"PATCH"))).status,200);
  assert.equal((await posts.PATCH(req({id,status:"published"},undefined,{},"PATCH"))).status,404);
  assert.deepEqual((await list("?placeId="+shop)).posts,[]);
});

test("작업 중 오류가 나면 전체 트랜잭션을 되돌린다",async()=>{
  await reports.POST(req({...report,target_id:shops[10].id}));
  const before=(await db.query("select id from reports")).rows.length;
  assert.ok(before>0);
  await assert.rejects(sqlTransaction(async query=>{
    await query("delete from reports");
    throw Error("rollback");
  }),/rollback/);
  assert.equal((await db.query("select id from reports")).rows.length,before);
});
