// A throwaway database and synthetic clock. Never send a test hit to production.
import {test} from "node:test";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {readFile} from "node:fs/promises";
import {createHash,randomBytes} from "node:crypto";
import {PGlite} from "@electric-sql/pglite";
import * as usage from "../src/lib/usage.ts";
registerHooks({
  resolve(id,ctx,next) {
    if (id==="@/lib/db") return {url:"data:text/javascript,export const sql=(...args)=>globalThis.fixtureSql(...args)",shortCircuit:true};
    if (id.startsWith("@/lib/")) return next(new URL("../src/"+id.slice(2)+".ts",import.meta.url).href,ctx);
    return next(id,ctx);
  },
});
const api = await import("../src/app/api/usage/route.ts");
const endpoint="https://app.invalid/api/usage";
function hit(body,extra={},consent=usage.usageDetailConsent) {
  return api.POST(new Request(endpoint,{method:"POST",body,headers:{
    "sec-fetch-site":"same-origin","x-osan-consent":consent,
    "content-type":"text/plain","content-length":String(Buffer.byteLength(body)),...extra,
  }}));
}

test("추가 통계는 허용한 코드와 수량을 정렬한 묶음만 받는다",async t=>{
  let writes=0;
  globalThis.fixtureSql=async()=>{writes++};
  process.env.DATABASE_URL="fixture";
  t.after(()=>{delete process.env.DATABASE_URL;delete globalThis.fixtureSql});
  for (const raw of ["","bus","bus:1\n","bus:1,","bus:03","bus:0","bus:100","_proto_:1","constructor:1",
    "route_go:-1","sec10:2","map:1,bus:3","jobs:1,jobs:1","bus:1,37.123:2","officials:1,의원:1",
    "from_search:1","view2:1","pageview:1","pageview:1,view2:1","day_back:1,day_first:1",
    "bus:15,changes:13,news:7","view2:2","map:1".repeat(100)]) {
    assert.equal((await hit(raw)).status,400,raw);
  }
  for (const extra of [{referer:"https://invalid.test/"},{cookie:"a=b"},{"content-length":"1"},
    {"content-type":"application/json"},{"content-encoding":"gzip"}]) assert.equal((await hit("bus:1",extra)).status,400);
  assert.equal((await hit("officials:1",{},usage.usageConsent)).status,400);
  assert.equal((await hit("officials:1",{"sec-fetch-site":"cross-site"})).status,403);
  assert.equal((await hit("bus:1",{},"")).status,403);
  assert.equal(writes,0);
});

test("신·구 집계의 실제 SQL 조합과 한국 날짜 경계, 전용 조회 권한, 보관일", async t=>{
  const db=new PGlite();
  const token=randomBytes(32).toString("hex");
  const env=process.env;
  const keys=["DATABASE_URL","VERCEL_ENV","OSAN_USAGE_REPORT_SHA256"];
  const prior=keys.map(k=>env[k]);
  t.after(async()=>{
    await db.close();
    delete globalThis.fixtureSql;
    keys.forEach((k,i)=>{if(prior[i]==null) delete env[k];else env[k]=prior[i]});
  });
  for(const file of ["004_usage","005_usage_metrics"]) {
    await db.exec(await readFile(new URL("../migrations/"+file+".sql",import.meta.url),"utf8"));
  }
  const day="2031-01-01";
  await db.exec(`insert into usage_daily values ('2030-10-03','pageview',15),('2030-10-04','pageview',3),
    ('2030-12-31','bus',8), ('2031-01-03','traffic',20);
    insert into usage_metrics_daily values ('2030-10-03','day_back',2),('2030-10-04','day_back',1)`);
  await assert.rejects(db.query("insert into usage_metrics_daily values ('2030-12-31','hospital',1)"));
  let reads=0,writes=0;
  globalThis.fixtureSql=async(sql,params)=>{
    if (/^select/i.test(sql)) reads++; else writes++;
    return (await db.query(sql,params)).rows;
  };
  const get=(auth=token,extra={},suffix="")=>api.GET(new Request(endpoint+suffix,{
    headers:{...(auth && {authorization:"Bearer "+auth}),...extra},
  }));
  env.DATABASE_URL="fixture";
  t.mock.timers.enable({apis:["Date"],now:Date.parse(day+"T00:00:00+09:00")});
  env.VERCEL_ENV="production";
  delete env.OSAN_USAGE_REPORT_SHA256;
  assert.equal((await get()).status,404);
  env.OSAN_USAGE_REPORT_SHA256=createHash("sha256").update(token).digest("hex");
  for(const res of [await get(""),await get("0".repeat(64)),await get(token,{cookie:"a=b"}),
    await get(token,{origin:"https://app.invalid"}),await get(token,{referer:endpoint}),await get(token,{},"?query")]){
    assert.equal(res.status,404);
    assert.equal(await res.text(),"");
    assert.equal(res.headers.get("cache-control"),"no-store");
  }
  env.VERCEL_ENV="preview";
  assert.equal((await get()).status,404);
  assert.equal(reads,0);
  env.VERCEL_ENV="production";
  assert.equal((await hit("day_first:1,from_share:1,officials:1,pageview:1,view2:1")).status,204);
  assert.equal((await hit("bus:3,officials:2,share_open:1")).status,204);
  assert.equal((await hit("bus",{},usage.usageConsent)).status,204);
  assert.equal(writes,3);
  for(const table of ["usage_daily","usage_metrics_daily"]) {
    assert.equal((await db.query("select min(day)::text as oldest from "+table)).rows[0].oldest,"2030-10-04");
  }
  const response=await get();
  assert.equal(response.status,200);
  assert.match(response.headers.get("cache-control"),/private, no-store/);
  const data=await response.json();
  assert.equal(data.today,day);
  assert.deepEqual(data.rows.filter(x=>x.feature==="bus"),[
    {day:"2030-12-31",feature:"bus",total:8},{day,feature:"bus",total:4},
  ]);
  assert.equal(data.rows.find(x=>x.feature==="officials").total,3);
  assert.equal(data.rows.find(x=>x.feature==="traffic"),undefined);
  assert.equal(JSON.stringify(data).includes(token),false);
  assert.equal(reads,1);
  for (const code of usage.detailEvents) {
    await db.query("insert into usage_metrics_daily values ('2030-12-28',$1,1)",[code]);
  }
  const message = await get();
  assert.equal((await message.json()).rows.filter(x=>x.day==="2030-12-28").length,usage.detailEvents.length);
  delete env.DATABASE_URL;
  assert.equal((await get()).status,503);
  assert.equal((await hit("traffic:1")).status,503);
});

async function tab(t, seed=[], {referrer="",entry="https://app.invalid/"}={}) {
  const storage=new Map(seed), sent=[];
  const win=Object.assign(new EventTarget(),{
    localStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},
  });
  const doc=Object.assign(new EventTarget(),{visibilityState:"visible",referrer});
  globalThis.window=win;
  globalThis.document=doc;
  globalThis.location=new URL(entry);
  t.mock.timers.enable({apis:["Date","setTimeout"],now:Date.parse("2031-05-01T23:58:55+09:00")});
  const initial=Date.now();
  t.mock.method(performance,"now",()=>Date.now()-initial);
  t.mock.method(performance,"getEntriesByType",()=>[{name:entry}]);
  t.mock.method(globalThis,"fetch",async(path,init)=>{
    assert.equal(path,"/api/usage");
    assert.equal(init.referrerPolicy,"no-referrer");
    assert.equal(init.credentials,"omit");
    assert.equal(init.redirect,"error");
    sent.push(init);
  });
  const mod=await import("../src/lib/usage-client.ts?test="+encodeURIComponent(t.name));
  const once={current:false};
  let clean=mod.watchUsage(once);
  t.after(()=>{clean(); delete globalThis.window;delete globalThis.document;delete globalThis.location;});
  return {mod,storage,sent,win,tick:ms=>t.mock.timers.tick(ms),
    remount:()=>{clean();clean=mod.watchUsage(once)},
    visible:v=>{doc.visibilityState=v?"visible":"hidden";doc.dispatchEvent(new Event("visibilitychange"))}};
}
const basic="osan:statistics:v1", extra="osan:statistics:v2", dayKey="osan:statistics:last-day";
const both=[[basic,"yes"],[extra,"yes"]];
test("기본만 동의한 탭의 이전 유입·시간·메뉴를 추가 통계로 소급하지 않는다",async t=>{
  const {mod:m,storage,sent,tick,visible}=await tab(t,[[basic,"yes"]],{referrer:"https://www.google.com/search?q=private"});
  m.recordUsage("officials");
  const done=m.startUsageAction("share");
  tick(19000);
  assert.deepEqual(sent.map(x=>x.body),["pageview"]);
  m.saveChoice("detail",true);
  done();
  m.recordUsage("jobs");
  m.recordUsage("news");
  m.recordUsage("jobs");
  visible(false);
  tick(70000);
  visible(true);
  tick(70000);
  assert.equal(sent.at(-1).keepalive,true);
  assert.deepEqual(sent.map(x=>x.body),["pageview","jobs:2,news:1"]);
  assert.equal(storage.has(dayKey),false);
  m.saveChoice("detail",false);
  m.recordUsage("officials");
  m.recordUsage("bus");
  assert.equal(sent.at(-1).body,"bus");
});
test("화면 표시 시간만 누적, 중복 표시·숨김·페이지 종료와 빈 전송 방지",async t=>{
  const {mod:m,win,storage,sent,tick,remount,visible}=await tab(t,both,
    {entry:"https://app.invalid/?place=site-00000000000001#private",referrer:"https://private.invalid/?q=secret"});
  remount();
  m.recordUsage("officials");
  tick(4000);
  visible(false);
  win.dispatchEvent(new Event("pagehide"));
  tick(300000);
  assert.equal(sent.length,1);
  assert.equal(sent[0].body,"day_first:1,from_share:1,officials:1,pageview:1,view2:1");
  assert.equal(storage.size,3);
  assert.match(storage.get(dayKey),/^\d+$/);
  visible(true);
  tick(5999);
  assert.equal(sent.length,1);
  tick(1);
  tick(5000);
  assert.equal(sent[1].body,"sec10:1");
  tick(45000);
  tick(5000);
  tick(300000);
  assert.equal(sent.length,3);
  assert.equal(sent[2].body,"sec60:1");
  for (const {body,headers} of sent) {
    assert.ok(usage.parseUsageBatch(body));
    assert.equal(headers["X-Osan-Consent"],usage.usageDetailConsent);
  }
});
test("동의 철회 때 전송 전후의 묶음·방문 날짜·비동기 공유를 정리",async t=>{
  const {mod:m,win,storage,sent,tick}=await tab(t,both);
  const done=m.startUsageAction("route");
  tick(5000);
  assert.equal(sent.length,1);
  m.recordUsage("officials");
  m.saveChoice("statistics",false);
  assert.equal(sent[0].signal.aborted,true);
  assert.equal(storage.size,0);
  assert.equal(m.saveChoice("detail",true),false);
  m.saveChoice("statistics",true);
  assert.equal(m.allowed("detail"),false);
  m.saveChoice("detail",true);
  done();
  m.recordUsage("bus");
  storage.delete(extra);
  win.dispatchEvent(Object.assign(new Event("storage"),{key:extra,newValue:null}));
  tick(120000);
  assert.equal(sent.length,1);
});
test("허용 신호만 정렬하고 한 번에 주제당 15회와 전체 32회 이하",async t=>{
  const {mod:m,sent,tick}=await tab(t,both);
  for(let n=0;n<80;n++) {
    m.recordUsage("bus");
    m.recordUsage("pay");
    m.recordUsage("news");
    m.recordUsage("secret");
  }
  tick(5000);
  assert.equal(sent.length,1);
  const batch=usage.parseUsageBatch(sent[0].body);
  assert.ok(batch);
  assert.equal([...batch.values()].reduce((a,b)=>a+b),32);
  assert.ok(sent[0].body.length<=usage.maxBatchBytes);
});
for (const [name,days,dayCode,referrer,source] of [
  ["오늘",0,"","https://app.invalid/sources","self"],
  ["어제",1,"day_back:1,","https://search.naver.com/?q=unseen","search"],
  ["89일 전",89,"day_back:1,","https://www.instagram.com/private","social"],
  ["90일 전",90,"day_first:1,","https://nottwitter.com/private","other"],
  ["미래 날짜",-1,"day_first:1,","","direct"],
]) test("날짜만으로 구분하는 재방문과 출처 분류 "+name,async t=>{
  const today=Date.parse("2031-05-01T00:00:00Z")/86400000;
  const {sent,tick}=await tab(t,[...both,[dayKey,String(today-days)]],{referrer});
  tick(5000);
  assert.equal(sent[0].body,dayCode+"from_"+source+":1,pageview:1,view2:1");
});
