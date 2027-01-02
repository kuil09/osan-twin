// All origin requests and credentials below are synthetic. SQL runs in memory.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { gzipSync } from "node:zlib";
import { PGlite } from "@electric-sql/pglite";
import { readFile } from "node:fs/promises";

const src=new URL("../src/",import.meta.url);
const loaded=new Set();
const stub=code=>({url:"data:text/javascript,"+encodeURIComponent(code),shortCircuit:true});
registerHooks({resolve(id,ctx,next){
  if (!ctx.parentURL?.startsWith(src.href)) return next(id,ctx);
  if (id==="@/lib/db") return stub("export const sql=(...args)=>globalThis.sqlSpy(...args)");
  if (id==="@/lib/home-candidate") return stub("export const homeDistrict=lon=>'테스트'+Math.round(lon*100)+'동'");
  if (!id.startsWith("@/") && !id.startsWith(".")) return next(id,ctx);
  const url=id.startsWith("@/") ? new URL(id.slice(2),src) : new URL(id,ctx.parentURL);
  if (id.endsWith(".json")) {
    const file=url.pathname.split("/").at(-1);
    loaded.add(file);
    if (file==="apt_profiles.json") return stub("export default {complexes:[]}");
    if (file==="home-addresses.json") return stub("export default {rows:[]}");
    if (file==="osaek-reviewed.json") return stub("export default globalThis.payReview");
    if (file==="academy-directory.json") return stub("export default globalThis.schoolReview");
    return {url:url.href,importAttributes:{type:"json"},shortCircuit:true};
  }
  return next(url.href+".ts",ctx);
}});

test("일일 점검과 사용자 요청이 같은 예약·예산을 쓰고 잡아바 미완료 응답을 두 시간 뒤 교체한다",async t=>{
  const pg=new PGlite();
  const env=process.env;
  t.after(async()=>{
    process.env=env;
    delete globalThis.sqlSpy;
    delete globalThis.payReview;
    delete globalThis.schoolReview;
    delete globalThis.osanOriginLanes;
    await pg.close();
  });
  await pg.exec(await readFile(new URL("../migrations/002_local_refresh.sql",import.meta.url),"utf8"));
  const day=(await pg.query("select (now() at time zone 'Asia/Seoul')::date::text as day")).rows[0].day;
  const now=Date.parse(day+"T01:00:00+09:00"), hour=3600_000;
  const prior=new Date(Date.parse(day)-24*hour).toISOString().slice(0,10);
  t.mock.timers.enable({apis:["Date"],now});
  process.env={VERCEL_ENV:"production"};
  globalThis.sqlSpy=async(text,args)=>(await pg.query(text,args)).rows;
  const shop={name:"테스트상점",address:"청학로 1",legal:"청학동",industry:"문구"};
  globalThis.payReview={asOf:prior,registrations:1,items:[shop]};
  globalThis.schoolReview={asOf:prior,buildings:[],items:[{id:"1000",name:"테스트학원",address:"청학로 1"}]};
  const calls=[];
  const fetch=t.mock.method(globalThis,"fetch",async(url,init)=>{
    assert.equal(init.cache,"no-store");
    assert.equal(init.redirect,"error");
    const u=new URL(url), table=u.pathname.split("/").at(-1);
    calls.push(table);
    const respond=(row,count=row.length)=>Response.json({[table]:[
      {head:[{list_total_count:count},{RESULT:{CODE:"INFO-000"}}]},{row}
    ]});
    if (table==="acaInsTiInfo") {
      if (Date.now()<now+4*hour) return respond([]); // Incomplete directory.
      const district=u.searchParams.get("ADMST_ZONE_NM"), city=district==="오산시";
      return respond([{ATPT_OFCDC_SC_CODE:"J10",ADMST_ZONE_NM:district,ACA_ASNUM:city?"1234":"2345",
        ACA_NM:"테스트"+district,ACA_INSTI_SC_NM:city?"학원":"교습소",REG_STTUS_NM:"개원",FA_RDNMA:"경기도 오산시 청학로 1"}]);
    }
    if (table==="RegionMnyFacltStus") {
      assert.equal(u.searchParams.get("SIGUN_NM"),"오산시");
      const start=(Number(u.searchParams.get("pIndex"))-1)*1000;
      return respond(Array.from({length:1000},(_,i)=>({
        SIGUN_NM:"오산시",CMPNM_NM:"테스트상점"+(start+i),REFINE_ROADNM_ADDR:"경기도 오산시 테스트로 1",
        LEAD_TAX_MAN_STATE:"계속사업자",LEAD_TAX_MAN_STATE_CD:"01",CLSBIZ_DAY:null,
        INDUTYPE_NM:"문구",REFINE_LOTNO_ADDR:"경기도 오산시 청학동 1",FRCS_NO:"fixture-"+(start+i),
        REFINE_WGS84_LAT:"37.15",REFINE_WGS84_LOGT:127.03+(i%8)*.01,
      })),5000);
    }
    if (Date.now()>=now+8*hour && Date.now()<now+10*hour) return new Response("unavailable",{status:503});
    if (table==="GGJOBABARECRUSTM" && Date.now()<now+2*hour)
      return respond(Array.from({length:1000},()=>({})),3001);
    assert.ok(["GGJOBABARECRUSTM","JobFndtnPublJob"].includes(table));
    return Response.json({RESULT:{CODE:"INFO-200"}});
  });

  const {refreshDirectories}=await import("../src/lib/live/daily-directories.ts");
  const run=()=>refreshDirectories(Date.now());
  const api=async name=>{
    const {GET}=await import("../src/app/api/"+name+"/route.ts");
    return async()=> (await GET(new Request("https://example.invalid/api/"+name))).json();
  };
  const jobs=await api("jobs");
  assert.ok(!loaded.has("academy-directory.json") && !loaded.has("osaek-reviewed.json"));
  const academies=await api("academies");
  assert.ok(!loaded.has("osaek-reviewed.json"));
  const pay=await api("osaek-pay");
  const {GET:payRead}=await import("../src/app/api/osaek-pay/route.ts");
  const projection=(query="?view=badges")=>payRead(new Request("https://example.invalid/api/osaek-pay"+query));
  for(const args of ["?view=badges&store=test","?view=badges&view=badges","?view=all"]) {
    const blocked=await projection(args);
    assert.equal(blocked.status,400);
    assert.equal(blocked.headers.get("cache-control"),"no-store");
  }

  assert.deepEqual(await run(),{jobs:"missing",academies:"missing",pay:"missing"});
  globalThis.payReview.asOf=day;
  assert.deepEqual(await run(),{jobs:"missing",academies:"missing",pay:"reviewed"});
  process.env.GG_OPENAPI_KEY=process.env.NEIS_API_KEY="fixture-private";
  assert.deepEqual(await run(),{jobs:"waiting",academies:"waiting",pay:"reviewed"});
  assert.equal(fetch.mock.callCount(),0);

  process.env.DATABASE_URL="fixture";
  const [report,list,schools,stores]=await Promise.all([run(),jobs(),academies(),pay()]);
  assert.deepEqual(report,{jobs:"partial",academies:"error",pay:"reviewed"});
  assert.equal(list.partial,true);
  assert.equal(list.jobaba.enterprise,"partial");
  assert.equal(list.jobaba.government,"complete");
  assert.equal(list.jobaba.received,0);
  const cached=async()=>(await pg.query("select payload::jsonb p from local_refresh where id='public-directory-v1-jobs'")).rows[0].p;
  assert.equal((await cached()).partialCount,0);
  const {GET:jobsResponse}=await import("../src/app/api/jobs/route.ts");
  const currentResponse=()=>jobsResponse(new Request("https://example.invalid/api/jobs"));
  const assertRemaining=async(seconds)=>{
    const response=await currentResponse();
    const data=await response.json();
    assert.equal(data.validUntil,Date.now()+seconds*1000);
    assert.equal(response.headers.get("CDN-Cache-Control"),"public, s-maxage="+seconds+", must-revalidate");
  };
  assert.equal(schools.stale,true);
  assert.equal(schools.validUntil,now+4*hour);
  assert.equal(stores.validUntil,now+23*hour);
  assert.equal(stores.archived,true);
  assert.equal(calls.filter(s=>s==="acaInsTiInfo").length,2);
  assert.equal(calls.filter(s=>s==="GGJOBABARECRUSTM").length,3);
  assert.equal(calls.filter(s=>s==="JobFndtnPublJob").length,1);
  t.mock.timers.tick(2*hour-15000);
  await assertRemaining(15);
  t.mock.timers.tick(14999);
  assert.deepEqual(await run(),{jobs:"partial",academies:"waiting",pay:"reviewed"});
  assert.equal(fetch.mock.callCount(),6);
  t.mock.timers.tick(1);
  assert.deepEqual(await run(),{jobs:"ok",academies:"waiting",pay:"reviewed"});
  assert.equal((await jobs()).partial,false);
  assert.equal(fetch.mock.callCount(),8);
  t.mock.timers.tick(2*hour);

  // A shared pay hit is reused by both paths without local address tables.
  const body=gzipSync(JSON.stringify(globalThis.payReview)).toString("base64");
  globalThis.payReview.asOf=prior;
  await pg.query("insert into local_refresh(id,payload) values($1,$2)",
    ["public-directory-v1-pay",JSON.stringify({day,body,expires:Date.now()+hour})]);
  assert.deepEqual(await run(),{jobs:"ok",academies:"ok",pay:"ok"});
  const [roster,payHit]=await Promise.all([academies(),pay()]);
  assert.equal(roster.stale,false);
  assert.equal(roster.validUntil,Date.now()+12*hour);
  assert.equal(payHit.archived,false);
  assert.equal(payHit.validUntil,Date.now()+hour);
  assert.ok(!loaded.has("apt_profiles.json") && !loaded.has("home-addresses.json"));
  assert.equal(fetch.mock.callCount(),10);
  // Expiry triggers exactly one five-page scan, even with a simultaneous tap.
  t.mock.timers.tick(hour);
  const [fresh,current,summary]=await Promise.all([run(),pay(),projection().then(r=>r.json())]);
  assert.deepEqual(Object.keys(summary).sort(),["asOf","flags","revision","stale","validUntil"]);
  assert.equal(summary.validUntil,current.validUntil);
  assert.equal(summary.asOf,current.asOf);
  assert.equal(summary.stale,false);
  assert.match(summary.flags,/^0+$/);
  assert.ok(JSON.stringify(summary).length<1024);
  assert.equal(fresh.pay,"ok");
  assert.equal(current.items.length,5000);
  assert.doesNotMatch(JSON.stringify(current),/fixture-|FRCS_NO/);
  assert.equal(calls.filter(s=>s==="RegionMnyFacltStus").length,5);
  assert.ok(loaded.has("apt_profiles.json") && loaded.has("home-addresses.json"));
  const reservations=(await pg.query("select payload::jsonb->>'used' as n from local_refresh where id like 'origin-budget-v1-%' order by id")).rows;
  assert.deepEqual(reservations.map(r=>r.n),["16","8"]);

  // The combined API and archived response cannot be kept past the shared
  // six-hour deadline even when fetched seconds before expiry.
  t.mock.timers.tick(3*hour-15000);
  await assertRemaining(15);
  t.mock.timers.tick(15000);
  const before=calls.length;
  const [failure,safe]=await Promise.all([run(),jobs()]);
  assert.equal(failure.jobs,"error");
  assert.equal(safe.partial,true);
  assert.equal(safe.checkedAt,null);
  assert.equal(safe.jobaba.mode,"export");
  assert.equal(safe.jobaba.received,0);
  const entry=await cached();
  assert.equal(entry.status,"error");
  assert.equal(entry.reason,"unavailable");
  assert.equal(entry.successAt,now+2*hour);
  assert.equal(entry.retryAt,now+10*hour);
  assert.equal(entry.partialBody,undefined);
  assert.equal(entry.partialCount,undefined);
  // Do not assume an empty withdrawal journal on a missing secret or DB.
  for(const key of ["GG_OPENAPI_KEY","DATABASE_URL"]){
    const original=process.env[key];
    delete process.env[key];
    const missing=await jobs();
    assert.equal(missing.partial,true);
    assert.equal(missing.items.some(job=>job.jobaba),false);
    process.env[key]=original;
  }
  // An outage fallback still expires when the provider can be tried again.
  t.mock.timers.tick(2*hour-15000);
  await assertRemaining(15);
  t.mock.timers.tick(14999);
  await Promise.all(Array.from({length:25},jobs));
  assert.equal(calls.length,before+2);
  t.mock.timers.tick(1);
  const recovered=await jobs();
  assert.equal(recovered.jobaba.mode,"api");
  assert.equal(recovered.partial,false);
  assert.equal((await cached()).count,0);
  assert.equal(calls.length,before+4);
});

test("정부24는 9종을 한 번만 조회하고 공개용 필드로 공유하며 불완전한 응답은 4시간 뒤 갱신한다",async t=>{
  const pg=new PGlite();
  const env=process.env;
  t.after(async()=>{
    process.env=env;
    delete globalThis.sqlSpy;
    delete globalThis.osanOriginLanes;
    await pg.close();
  });
  const {readFile}=await import("node:fs/promises");
  await pg.exec(await readFile(new URL("../migrations/002_local_refresh.sql",import.meta.url),"utf8"));
  const day=(await pg.query("select (now() at time zone 'Asia/Seoul')::date::text as day")).rows[0].day;
  const now=Date.parse(day+"T01:00:00+09:00"),hour=3600000;
  t.mock.timers.enable({apis:["Date"],now});
  process.env={VERCEL_ENV:"production",DATABASE_URL:"fixture",ODCLOUD_SERVICE_KEY:"local-private"};
  globalThis.sqlSpy=async (text,params)=>(await pg.query(text,params)).rows;
  const fetch=t.mock.method(globalThis,"fetch",async url=>{
    const id=url.searchParams.get("cond[서비스ID::EQ]");
    if (Date.now()<now+4*hour) return Response.json({data:[]});
    if (Date.now()>=now+16*hour && Date.now()<now+20*hour && id==="641000000137") return Response.json({matchCount:0,data:[]});
    return Response.json({matchCount:1,data:[{서비스ID:id,수정일시:day,신청기한:"접수일로부터 1개월",비공개:"never-export"}]});
  });
  const {refreshBenefits,benefitsFeed}=await import("../src/lib/live/benefits.ts");
  // An entirely rejected group must be reported as a failed attempt. Do
  // not publish an empty list as a success or a fresh partial directory.
  await assert.rejects(refreshBenefits(day),/unavailable/);
  const failure=(await pg.query("select payload::jsonb as p from local_refresh where id='public-directory-v1-benefits'")).rows[0].p;
  assert.equal(failure.status,"error");
  assert.equal(failure.successAt,0);
  assert.equal(failure.partialBody,undefined);
  assert.equal(failure.retryAt,now+4*hour);
  t.mock.timers.tick(4*hour-1);
  assert.deepEqual(await benefitsFeed(),{items:[],checkedAt:null,partial:true,validUntil:now+4*hour});
  assert.equal(fetch.mock.callCount(),9);
  t.mock.timers.tick(1);
  const [state,feed]=await Promise.all([refreshBenefits(day),benefitsFeed()]);
  assert.equal(state,"ok");
  assert.equal(feed.items.length,9);
  assert.equal(feed.validUntil,now+16*hour);
  assert.doesNotMatch(JSON.stringify(feed),/never-export|local-private/);
  assert.equal(fetch.mock.callCount(),18);
  t.mock.timers.tick(12*hour);
  assert.equal(await refreshBenefits(day),"partial");
  assert.equal(fetch.mock.callCount(),27);
  const row=(await pg.query("select payload::jsonb as p from local_refresh where id='public-directory-v1-benefits'")).rows[0].p;
  assert.equal(row.successAt,now+4*hour);
  assert.equal(row.partialCount,8);
  t.mock.timers.tick(4*hour-1);
  assert.equal((await benefitsFeed()).items.length,8);
  assert.equal((await benefitsFeed()).validUntil,now+20*hour);
  assert.equal(fetch.mock.callCount(),27);
  t.mock.timers.tick(1);
  assert.equal((await benefitsFeed()).items.length,9);
  assert.equal(fetch.mock.callCount(),36);
  assert.equal((await pg.query("select payload::jsonb->>'used' as n from local_refresh where id='origin-budget-v1-gov24'")).rows[0].n,"36");
});
