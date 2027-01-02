// Synthetic portal, secrets and SQL only. The actual daily claim is exercised in PGlite.
import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, createHash } from "node:crypto";
import { registerHooks } from "node:module";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import { terms, getRelease, inspectReleases } from "./portal-release-core.mjs";
import catalog from "../src/lib/osan-catalog.json" with { type:"json" };
import evidence from "../docs/osan-releases.json" with { type:"json" };
import config from "../vercel.json" with { type:"json" };

const src = new URL("../src/",import.meta.url);
const stub = body=>({url:"data:text/javascript,"+encodeURIComponent(body),shortCircuit:true});
registerHooks({resolve(id,ctx,next) {
  if (!ctx.parentURL?.startsWith(src.href)) return next(id,ctx);
  if (id==="@/lib/db") return stub("export const sql=(...args)=>globalThis.mockSql(...args)");
  if (id==="@/lib/live/places") return stub("export const checkMedicalLists=async()=>globalThis.medicalProbe?.() ?? true");
  if (id==="@/lib/live/publisher-check") return stub("export const checkPublishers=async()=>globalThis.publisherProbe()");
  if (id==="@/lib/live/daily-directories") return stub("export const refreshDirectories=async()=>globalThis.lists()");
  if (id==="@/lib/live/local-refresh") return stub("export const calendarCapacity=48;export const sweepCalendar=async()=>globalThis.school()");
  if (id==="@/lib/live/benefits") return stub("export const refreshBenefits=async()=>globalThis.gov()");
  if (!id.startsWith("@/") && !id.startsWith(".")) return next(id,ctx);
  const url = id.startsWith("@/") ? new URL(id.slice(2),src) : new URL(id,ctx.parentURL);
  if (id.endsWith(".json")) return {url:url.href,importAttributes:{type:"json"},shortCircuit:true};
  if (id.endsWith(".mjs")) return next(url.href,ctx);
  return next(url.href+".ts",ctx);
}});

const { GET } = await import("../src/app/api/data-refresh/route.ts");
const { freshnessView } = await import("../src/lib/live/freshness-view.ts");
const { summaries, freshness } = await import("../src/lib/live/freshness.ts");
const { GET: report } = await import("../src/app/api/usage/route.ts");
const fixed = new URL("https://example.invalid/api/data-refresh");
function dataset(id,patch={}) {
  const item=catalog.items.find(x=>x.id===id);
  const value=evidence.items[id];
  return Response.json({
    "@context":"https://schema.org","@type":"Dataset",identifier:id,url:item.url,creator:{name:item.provider},
    isAccessibleForFree:true,encodingFormat:"CSV",license:terms[value.license],name:value.name,
    alternateName:value.edition,datePublished:value.published,dateModified:value.modified,
    variableMeasured:value.columns.map(name=>({name})),...patch,
  });
}
const first=catalog.items[0].id;
const next=catalog.items[1].id;

test("배포 메타데이터의 구조 변경과 접속 실패를 구분하고 응답 원문과 비밀을 보관하지 않는다",async()=>{
  let inFlight=0,peak=0;
  const changes=await inspectReleases(catalog,evidence,evidence.checkedOn,async (url,init)=>{
    assert.equal(init.redirect,"error");
    assert.equal(init.cache,"no-store");
    assert.deepEqual(Object.keys(init.headers),["Accept"]);
    assert.match(url,/^https:\/\/www\.data\.go\.kr\/catalog\/[0-9]+\/fileData\.json$/);
    peak=Math.max(peak,++inFlight);
    await Promise.resolve();
    inFlight--;
    const id=url.split("/")[4];
    if (id===first) return dataset(id,{license:{url:"untrusted"}});
    if (id===next) return dataset(id,{alternateName:"new-output"});
    if (id===catalog.items[2].id) return new Response("<html>untrusted</html>");
    return dataset(id);
  });
  assert.equal(peak,2);
  assert.equal(changes.attempted,catalog.items.length);
  assert.equal(changes.changes.length,3);
  assert.deepEqual(changes.changes.find(x=>x.id===first).fields,["license"]);
  assert.deepEqual(changes.changes.find(x=>x.id===next).fields,["edition"]);
  assert.equal(changes.changes.filter(x=>x.kind==="failed").length,1);
  assert.doesNotMatch(JSON.stringify(changes),/new-output|untrusted/);
  let attempts=0;
  const outage=await inspectReleases(catalog,evidence,evidence.checkedOn,async()=>{ attempts++;throw Error("bad"); });
  assert.ok(attempts>=4 && attempts<=5);
  assert.equal(outage.changes.length,catalog.items.length);
  assert.equal(outage.attempted,attempts);
  for(const body of [null,{error:"점검 중"},{"@type":"Dataset",identifier:"another"}]) {
    const unknown=await inspectReleases(catalog,evidence,evidence.checkedOn,async()=>Response.json(body));
    assert.ok(unknown.attempted<=5);
    assert.ok(unknown.changes.every(change=>change.kind==="failed"));
  }
  await assert.rejects(getRelease(catalog.items[0],evidence.checkedOn,async()=>new Response(new Uint8Array(524289))),/포털 응답 실패/);
});

test("조회 자격과 갱신 자격을 서로 사용할 수 없고 프리뷰·임의 입력은 저장소 접근 전 거절한다",async t=>{
  const env=process.env, secret=randomBytes(32).toString("hex"), read=randomBytes(32).toString("hex");
  let queries=0;
  process.env={VERCEL_ENV:"production",VERCEL:"1",DATABASE_URL:"fixture",CRON_SECRET:secret,
    OSAN_USAGE_REPORT_SHA256:createHash("sha256").update(read).digest("hex")};
  globalThis.mockSql=async()=>{queries++;return [];};
  t.after(()=>{process.env=env;delete globalThis.mockSql;});
  t.mock.method(globalThis,"fetch",()=>assert.fail("real fetch"));
  const run=(auth=secret,headers={},method="GET",query="")=>GET(new Request(fixed.href+query,{
    headers:{authorization:"Bearer "+auth,...headers},method}));
  for (const result of [await run(read),await run(""),await run(secret,{cookie:"a=b"}),await run(secret,{origin:fixed.origin}),
    await run(secret,{referer:fixed.href}),await run(secret,{},"POST"),await run(secret,{},"GET","?force=1"),
    await report(new Request("https://example.invalid/api/usage",{headers:{authorization:"Bearer "+secret,"x-osan-freshness":"1"}}))]){
    assert.equal(result.status,404);
    assert.match(result.headers.get("cache-control"),/no-store/);
  }
  delete process.env.CRON_SECRET;
  assert.equal((await run()).status,404);
  process.env.CRON_SECRET=secret;
  process.env.VERCEL_ENV="preview";
  assert.equal((await run()).status,404);
  assert.equal(queries,0);
  assert.equal(globalThis.fetch.mock.callCount(),0);
  for (const route of ["data-refresh","calendar","nearby","life","school-calendar"]) {
    assert.deepEqual(config.functions["src/app/api/"+route+"/route.ts"].regions,["icn1"]);
  }
  assert.deepEqual(config.crons,[{path:fixed.pathname,schedule:"0 20 * * *"}]);
});

test("동시 실행 중 한 건만 원본에 접근한다. 운영자 조회는 공개 목록·학교 코드·이용자 정보 없이 집계만 전달한다",async t=>{
  const pg=new PGlite();
  const env=process.env, token=randomBytes(32).toString("hex"), key=randomBytes(32).toString("hex");
  const read=randomBytes(32).toString("hex");
  process.env={VERCEL_ENV:"production",VERCEL:"1",DATABASE_URL:"fixture",CRON_SECRET:token,OSAN_RELAY_TOKEN:key,
    OSAN_USAGE_REPORT_SHA256:createHash("sha256").update(read).digest("hex")};
  t.after(async()=>{
    await pg.close();process.env=env;
    for(const k of ["mockSql","school","lists","gov","publisherProbe"])delete globalThis[k];
  });
  let tries=0,schools=0,paid=0,gets=0,relay=0,probes=0;
  globalThis.publisherProbe=()=>{
    probes++;
    const at=Date.now();
    const data=Object.fromEntries(["city-blog","mp-blog","mayor-blog","city-video","mp-video","art-video","culture-video"]
      .map(k=>[k,{status:"ok",attemptedAt:at,successAt:at,count:0}]));
    if(probes===1)data["mp-video"]={status:"timeout",attemptedAt:at,successAt:at-86400000};
    return data;
  };
  globalThis.mockSql=async (sql,params)=>sql.includes("usage_daily")?[]:(await pg.query(sql,params)).rows;
  globalThis.school=()=>schools++;
  globalThis.lists=()=>{tries++;return {jobs:"partial",academies:"ok",pay:"reviewed"};};
  globalThis.gov=()=>{paid++;return "ok";};
  await pg.exec(await readFile(new URL("../migrations/002_local_refresh.sql",import.meta.url),"utf8"));
  const seed=(id,data)=>pg.query("insert into local_refresh(id,payload) values ($1,$2)",[id,JSON.stringify(data)]);
  const day=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
  const yesterday=new Date(Date.now()-15*3600000).toISOString().slice(0,10);
  await seed("daily-data-check-v1",{day:yesterday,successAt:1234,portalSuccessAt:2345,portal:{
    changes:[{id:first,kind:"changed",fields:["license"]}],
  }});
  await seed("neis-school-calendar-v1",{items:["never-export"],sources:{"never-export":{status:"ok",titles:30},"other":{status:"failed"}}});
  await seed("public-directory-v1-jobs",{day,partialBody:"never-export",body:"never-export",status:"partial",
    partialExpires:Date.now()+60_000,partialCount:11,reason:"never-export"});
  await seed("medical-directory-v1-clinic",{at:Date.now()-5000,count:264,body:"not-in-the-operator-view"});
  await seed("origin-budget-v1-gg",{day:Math.floor(Date.parse(day)/86400000),used:20,until:0});
  const row={used:30,limit:900,allowed:30,blocked:"pacing",retryAt:Date.now()+180_000};
  t.mock.method(globalThis,"fetch",async (url,req)=>{
    if(url==="https://osan-twin-data.under-09.workers.dev/ops/status"){
      relay++;
      assert.equal(req.headers.get("authorization"),"Bearer "+key);
      assert.equal(req.redirect,"error");
      assert.equal(req.cache,"no-store");
      const metric={used:1,limit:100,allowed:20,reason:key,system:token,stop:read,attemptedAt:Date.now()-1000};
      const data=Object.fromEntries(["gbisArrival","gbisLocation","tagoLocation","tagoRoutes","weather","air","cameras","clinic","pharmacy"].map(k=>[k,metric]));
      return Response.json({...data,water:{observedAt:Date.now()-1200000,successAt:Date.now()-1000,count:50,location:key}});
    }
    if(url==="https://osan-twin-data.under-09.workers.dev/its/status"){
      relay++;
      assert.equal(req.headers.get("authorization"),"Bearer "+key);
      assert.equal(req.redirect,"error");
      return Response.json({traffic:{...row,reason:"never-export"},events:{...row,observedAt:Date.now(),count:0}});
    }
    gets++;
    const id=url.split("/")[4];
    if (id===first) throw Error("private");
    return dataset(id,id===next?{name:"changed-data"}:{});
  });
  const call=()=>GET(new Request(fixed,{headers:{authorization:"Bearer "+token}}));
  const res=await Promise.all([call(),call(),call()]);
  for(const r of res)assert.equal(r.status,200);
  const result=await Promise.all(res.map(r=>r.json()));
  assert.deepEqual(result.map(x=>x.state).sort(),["duplicate","duplicate","partial"]);
  assert.equal(gets,catalog.items.length);
  assert.equal(result.find(x=>x.state==="partial").calendar,false);
  assert.deepEqual([tries,schools,paid],[1,1,1]);
  const summariesOnly=await summaries();
  assert.doesNotMatch(JSON.stringify(summariesOnly),/never-export.*never-export|changed-data/);
  const previous=summariesOnly.find(r=>r.id==="daily-data-check-v1").metrics;
  assert.equal(previous.successAt,1234);
  assert.equal(previous.portalSuccessAt,2345);
  assert.deepEqual(previous.portal.changes.find(r=>r.id===first).fields,["license"]);
  const get=(health={})=>report(new Request("https://example.invalid/api/usage",{headers:{authorization:"Bearer "+read,...health}}));
  assert.equal((await (await get()).json()).freshness,undefined);
  assert.equal(relay,0);
  const response=await get({"x-osan-freshness":"1"});
  assert.equal(response.status,200);
  assert.match(response.headers.get("cache-control"),/no-store/);
  const {freshness:view}=await response.json();
  assert.equal(relay,1);
  assert.equal(gets,catalog.items.length);
  assert.equal(view.budgets.length,5);
  assert.match(view.items.find(x=>x.id==="daily").detail,/점검 당시 잡아바 채용 · 학사일정 · 공공데이터포털/);
  assert.equal(view.budgets.find(x=>x.name==="경기데이터드림").used,20);
  assert.equal(view.items.find(x=>x.id==="schools").state,"attention");
  assert.equal(view.items.find(x=>x.id==="jobs").count,11);
  assert.equal(view.items.find(x=>x.id==="traffic").state,"waiting");
  assert.equal(view.items.find(x=>x.id==="events").count,0);
  assert.equal(view.changes.length,2);
  for(const word of [token,key,read,"never-export","changed-data","partialBody","payload"])assert.ok(!JSON.stringify(view).includes(word));
  const v2=await get({"x-osan-freshness":"2"});
  assert.equal(v2.status,200);
  const {freshness:extended}=await v2.json();
  assert.equal(extended.items.length,view.items.length+17);
  assert.equal(probes,1);
  assert.equal(extended.items.find(r=>r.id==="feed-mp-video").state,"error");
  assert.equal(extended.items.find(r=>r.id==="feed-mp-video").count,undefined);
  assert.equal(extended.items.find(r=>r.id==="feed-city-blog").count,0);
  assert.equal(extended.items.find(r=>r.id==="feed-city-blog").state,"ok");
  assert.equal(view.items.some(r=>r.id.startsWith("feed-")),false);
  assert.equal(result.find(x=>x.state==="partial").publisherFailures,1);
  assert.match(extended.items.find(r=>r.id==="daily").detail,/공식 소식/);
  assert.ok(extended.items.every(item=>/^[a-z0-9-]{1,40}$/.test(item.id)));
  assert.equal(extended.budgets.length,14);
  const medical=extended.items.find(r=>r.id==="clinic");
  assert.equal(medical.count,264);
  assert.equal(medical.name,"병의원 명부");
  assert.doesNotMatch(JSON.stringify(summariesOnly),/not-in-the-operator-view/);
  assert.equal(extended.items.find(x=>x.id==="water").state,"attention");
  assert.equal(extended.items.find(x=>x.id==="gbis-arrival").attemptedAt,undefined);
  assert.equal(relay,3);
  for(const word of [token,key,read,"never-export","changed-data","partialBody","payload"])assert.ok(!JSON.stringify(extended).includes(word));
  // Only a whole city check belongs in the daily success timestamp. These
  // are isolated in-memory fixtures, never an override of a production lease.
  globalThis.lists=()=>({jobs:"ok",academies:"ok",pay:"ok"});
  globalThis.fetch.mock.mockImplementation(async url=>url.endsWith("/its/status")
    ? Response.json({traffic:row}) : dataset(url.split("/")[4]));
  const savedGets=gets;
  for (const [coverageDay,checked,successful,complete] of [
    [day,4,4,false],[day,48,47,false],[yesterday,48,48,false],[day,48,48,true],
  ]) {
    await pg.exec("delete from local_refresh where id in ('daily-data-check-v1','neis-school-calendar-v1')");
    await seed("neis-school-calendar-v1",{progress:{day:coverageDay,checked,successful}});
    const record=await (await call()).json();
    assert.equal(record.calendar,complete);
    assert.equal(record.state,complete?"complete":"partial");
    const rows=await summaries();
    const progress=rows.find(r=>r.id==="neis-school-calendar-v1").metrics;
    assert.deepEqual([progress.coverageDay,progress.checked,progress.successful],[coverageDay,checked,successful]);
  }
  assert.equal(gets,savedGets);
  globalThis.medicalProbe=async()=>false;
  try {
    await pg.exec("delete from local_refresh where id='daily-data-check-v1'");
    assert.equal((await (await call()).json()).state,"partial");
    const report=freshnessView(Date.now(),await summaries(),null,{});
    assert.match(report.items.find(r=>r.id==="daily").detail,/병의원·약국/);
  } finally { delete globalThis.medicalProbe; }
  globalThis.mockSql=()=>Promise.reject(Error("private"));
  const unhealthy=await freshness();
  assert.equal(unhealthy.items.find(x=>x.id==="daily").state,"error");
  assert.equal(unhealthy.items.find(x=>x.id==="traffic").state,"waiting");
  assert.equal((await call()).status,503);
  assert.equal(gets,catalog.items.length);
});

test("한국 오전 6시 3분에 미실행을 경고하고, 전날 명부와 월별 할당 대기를 성공으로 보이지 않는다",()=>{
  const day="2027-01-02",start=Date.parse(day+"T00:00:00+09:00"), minute=60000;
  const before=start+(6*60+2)*minute;
  const row=(id,metrics)=>({id,metrics});
  const old=row("public-directory-v1-academies",{day:"2027-01-01",status:"ok",successAt:start-minute,expires:before+minute*12});
  const partial=row("public-directory-v1-jobs",{day,bodyPresent:true,saved:before-minute,expires:before+minute*119});
  const used=row("origin-budget-v1-neis",{day:Math.floor(Date.parse(day)/86400000)-1,used:900});
  const denied=row("origin-budget-v1-gg",{day:Math.floor(Date.parse(day)/86400000),used:240});
  const get=(id,now=before,extra=[])=>freshnessView(now,[old,partial,used,denied,...extra],null).items.find(item=>item.id===id);
  assert.equal(get("daily").state,"waiting");
  assert.equal(get("daily",before+minute).state,"error");
  const check=row("daily-data-check-v1",{day,startedAt:before,finishedAt:0});
  assert.equal(get("daily",before+minute,[check]).state,"waiting");
  assert.equal(get("daily",before+4*minute,[check]).state,"error");
  const first=row("neis-school-calendar-v1",{coverageDay:day,checked:4,successful:4,saved:before});
  const prior=row("neis-school-calendar-v1",{coverageDay:"2027-01-01",checked:48,successful:48,saved:start-minute});
  const stopped=row("daily-data-check-v1",{day,startedAt:before-minute,finishedAt:before,partial:true});
  assert.equal(get("schools",before+minute,[check,first]).state,"waiting");
  assert.equal(get("schools",before+4*minute,[check,first]).status,"일부 학교 점검 누락");
  assert.equal(get("schools",before,[prior]).status,"오늘 점검 대기");
  for (const [at,rows] of [[before,[stopped,prior]],[before+4*minute,[check,prior]],[before+minute,[prior]]]) {
    const item=get("schools",at,rows);
    assert.deepEqual([item.state,item.status,item.count],["error","오늘 조회 누락",0]);
    assert.match(item.detail,/지난 점검 중 48곳/);
  }
  assert.equal(get("academies").state,"waiting");
  assert.equal(get("jobs").state,"attention");
  assert.equal(get("jobs").successAt,undefined);
  assert.equal(get("jobs").retryAt,before+119*minute);
  assert.equal(get("budget-neis"),undefined);
  assert.equal(get("budget-gg").state,"error");
  assert.equal(get("pay").status,"오늘 검토본");
  const status=age=>freshnessView(before,[],{traffic:{used:1,allowed:1,limit:900,blocked:"pacing",count:2,observedAt:before-age}})
    .items.find(item=>item.id==="traffic").state;
  assert.equal(status(600000-1),"ok");
  assert.equal(status(600000),"waiting");
  assert.equal(status(-1),"waiting");
  assert.equal(get("jobs-archive",Date.parse("2027-01-15T00:00:00+09:00")).state,"error");
});

test("교통·공공 원본 관측과 단순 호출 기록은 구분하고 시각과 건수는 유효한 값만 쓴다",()=>{
  const now=Date.parse("2027-01-02T18:00:00+09:00"), h=3600000;
  const base={used:1,limit:12,allowed:5};
  const view=freshnessView(now,[],null,{
    gbisArrival:{...base,used:5,reason:"quota",count:45,successAt:now},
    gbisLocation:{...base,used:12,reason:"quota"},tagoRoutes:{...base,used:0},
    tagoLocation:{...base,reason:"unavailable"},water:{observedAt:now-h,successAt:now,count:72},
    cameras:{...base,count:9,attemptedAt:now-2*h},weather:{...base,observedAt:now-2*h,successAt:now-h},
    clinic:{...base,count:0,successAt:now-12*h+1},pharmacy:{...base,successAt:now-12*h},
    air:{...base,observedAt:now+1,successAt:now},
  });
  const item=id=>view.items.find(r=>r.id===id);
  for(const [id,state] of Object.entries({"gbis-arrival":"waiting","gbis-location":"error","tago-routes":"waiting",
    "tago-location":"error",water:"attention",cameras:"waiting",weather:"attention",clinic:"attention",pharmacy:"waiting",air:"waiting"}))
    assert.equal(item(id).state,state,id);
  assert.equal(item("gbis-arrival").successAt,undefined);
  assert.equal(item("gbis-arrival").count,undefined);
  assert.equal(item("cameras").count,undefined);
  assert.equal(item("clinic").count,0);
  assert.equal(item("air").observedAt,undefined);
  assert.equal(item("weather").observedAt,now-2*h);
  const missing=freshnessView(now,[],null,null);
  assert.equal(missing.items.filter(x=>x.status==="중계기 상태 조회 실패").length,12);
});

test("정기 점검은 48개교 실적을 분리하고, 돌발 조회와 전날 기상·의료·CCTV를 정상으로 오인하지 않는다",()=>{
  const day="2027-01-03", start=Date.parse(day+"T00:00:00+09:00");
  const provider={used:1,limit:900,allowed:5};
  const timeouts=freshnessView(start,[
    {id:"neis-school-calendar-v1",metrics:{coverageDay:day,checked:8,successful:6,timedOut:1,saved:start}},
  ],{},{}).items.find(item=>item.id==="schools");
  assert.match(timeouts.detail,/1곳은 응답 대기 시간을/);
  const items=(now,checked=48,successful=checked,coverageDay=day)=>freshnessView(now,[
    {id:"neis-school-calendar-v1",metrics:{coverageDay,checked,successful,saved:start}},
  ],{events:{...provider,observedAt:start,successAt:start,count:0}},{
    weather:{...provider,observedAt:start-3600000,successAt:start},
    cameras:{...provider,allowed:1,reason:"denied"},
    gbisArrival:{...provider,allowed:1,reason:"unavailable"},
    clinic:{...provider,attemptedAt:start,count:55,reason:"incomplete"},
    pharmacy:{...provider,attemptedAt:start,count:65,successAt:start},
  }).items;
  const row=(id,...args)=>items(...args).find(x=>x.id===id);
  assert.equal(row("weather",start+40*60000-1).state,"ok");
  assert.equal(row("weather",start+40*60000).state,"attention");
  assert.equal(row("events",start).observedAt,undefined);
  assert.equal(row("events",start).successAt,start);
  assert.equal(row("events",start).count,0);
  assert.equal(row("cameras",start).state,"error");
  assert.equal(row("gbis-arrival",start).state,"error");
  assert.equal(row("clinic",start).count,55);
  assert.equal(row("clinic",start).state,"attention");
  assert.equal(row("pharmacy",start).state,"ok");
  assert.equal(row("schools",start).state,"ok");
  assert.equal(row("schools",start).count,48);
  assert.equal(row("schools",start,4).state,"waiting");
  assert.equal(row("schools",start,48,47).successAt,undefined);
  assert.equal(row("schools",start,48,47).state,"attention");
  assert.equal(row("schools",start+7*3600000,4).state,"attention");
  assert.equal(row("schools",start+7*3600000,0).attemptedAt,undefined);
  assert.equal(row("schools",start+7*3600000,48,48,"2027-01-02").state,"error");
});

test("수위 조회 시간 초과는 승인된 형식과 단계만 운영자에게 알려준다",()=>{
  const now = Date.parse("2027-01-02T20:30:00+09:00");
  const item=timeoutAt=>freshnessView(now,[],null,{water:{attemptedAt:now,reason:"timeout",timeoutAt}})
    .items.find(r=>r.id==="water");
  assert.match(item("period-headers").detail,/24시간 수위 자료의 첫 응답/);
  assert.match(item("latest-body").detail,/최근 수위 한 건의 전송/);
  assert.doesNotMatch(item("unknown-value").detail,/unknown-value/);
  assert.equal(item("latest-headers").state,"error");
});

test("정상 조회 중에도 검토본의 교습비·공유 만료 3일 전부터 알리고 서울 자정에 구분한다",async()=>{
  const archive=async path=>JSON.parse(await readFile(new URL("../src/lib/live/"+path+".json",import.meta.url),"utf8")).asOf;
  const pay=await archive("osaek-reviewed"), academy=await archive("academy-directory");
  function row(id,day,n,offset=0) {
    const at=Date.parse(day+"T00:00:00+09:00")+n*86400000+offset;
    const view=freshnessView(at,[],null,{});
    assert.ok(view.items.length<=32);
    return view.items.find(item=>item.id===id+"-archive");
  }
  for(const [id,day,n] of [["pay",pay,31],["academy",academy,91]]) {
    assert.equal(row(id,day,0).state,"ok");
    assert.equal(row(id,day,n-3).status,"교체 임박");
    assert.equal(row(id,day,n,-1).state,"attention");
    assert.equal(row(id,day,n).state,"error");
    assert.match(row(id,day,n).detail,/공유 링크/);
  }
  assert.equal(row("pay",pay,27).state,"ok");
  assert.equal(row("academy",academy,12,-1).state,"ok");
  assert.equal(row("academy",academy,12).status,"교습비 제외 임박");
  assert.equal(row("academy",academy,15,-1).status,"교습비 제외 임박");
  assert.equal(row("academy",academy,15).status,"교습비 제외");
});

test("세 제공처가 동시에 멈춰도 모든 경고가 Mac 보고서의 32개 행 안에 남는다",()=>{
  const now=Date.parse("2027-01-02T09:00:00+09:00");
  const day=Math.floor(now/86400000);
  const items=freshnessView(now,["neis","gg","gov24"].map(id=>({
    id:"origin-budget-v1-"+id,metrics:{day,used:1,until:now+60000}
  })),null,{}).items;
  assert.ok(items.length<=32);
  const bad=items.find(i=>i.id==="budget-alerts");
  assert.equal(bad.state,"error");
  for (const name of ["나이스","정부24","경기데이터드림"]) assert.ok(bad.detail.includes(name));
});
