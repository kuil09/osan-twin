// node --experimental-strip-types --test scripts/check-public-directory.test.mjs
import test from "node:test";
import { gzipSync } from "node:zlib";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
const stub=code=>({url:"data:text/javascript,"+encodeURIComponent(code),shortCircuit:true});
const root=new URL("../src/lib/live/",import.meta.url);
registerHooks({
  resolve(spec,ctx,next){
    if (spec==="@/lib/db") return stub("export const sql=(...args)=>globalThis.sqlSpy(...args)");
    if (spec==="next/server") return stub("export const after=fn=>globalThis.work.push(fn)");
    if (spec==="@/lib/live/cache") return next(new URL("cache.ts"+new URL(ctx.parentURL).search,root).href,ctx);
    return next(spec,ctx);
  },
});
const fresh=index=>import(new URL("public-directory.ts?region="+index,root));
const ddl=await readFile(new URL("../migrations/002_local_refresh.sql",import.meta.url),"utf8");

test("a public lookup can return the review before refreshing and keeps a single background subscription",async t=>{
  globalThis.work=[];
  t.after(()=>delete globalThis.work);
  const {withinDirectoryDeadline: fast}=await fresh(0);
  t.mock.timers.enable({apis:["setTimeout"]});
  const cold=Promise.withResolvers();
  const hit=fast(cold.promise,true);
  t.mock.timers.tick(3499);
  cold.resolve({source:"shared"});
  assert.deepEqual(await hit,{source:"shared"});
  assert.equal(work.length,0);
  const slow=Promise.withResolvers();
  const answer=fast(slow.promise,true);
  t.mock.timers.tick(3500);
  assert.equal(await answer,null);
  assert.equal(work.length,1);
  slow.resolve({ok:true});
  await work[0]();
  assert.equal(await fast(Promise.resolve(9),true),9);
  assert.equal(await fast(Promise.reject(Error("closed")),false),null);
  const withoutReview=Promise.withResolvers();
  const waiting=fast(withoutReview.promise,false);
  t.mock.timers.tick(6499);
  withoutReview.resolve(42);
  assert.equal(await waiting,42);
  assert.equal(work.length,1);
});

test("six servers share one scan and the last permitted date, with cooldown on failure and no plaintext response",async t=>{
  const {day,row,midnight}=await fixture(t);
  const load=t.mock.fn(async()=>({items:[{name:"테스트 1234"}]}));
  const servers=await Promise.all(Array.from({length:6},(_,i)=>fresh(i+1)));
  const run=(s,f=load)=>s.directoryRead("pay",day,f);
  const responses=await Promise.all(servers.map(s=>run(s)));
  assert.equal(load.mock.callCount(),1);
  assert.ok(responses.some(Boolean));
  assert.ok(responses.every(r=>r==null||r.items[0].name==="테스트 1234"));
  assert.deepEqual(await run(await fresh(9)),{items:[{name:"테스트 1234"}]});
  const pay=await row("pay");
  assert.equal(pay.expires,midnight);
  assert.equal(JSON.stringify(pay).includes("테스트"),false);
  const broken=t.mock.fn(async()=>{throw Error("fixture")});
  const fail=(i)=>fresh(i).then(s=>s.directoryRead("jobs",day,broken));
  await assert.rejects(fail(12));
  assert.equal(await fail(13),null);
  assert.equal(broken.mock.callCount(),1);
  const server=await fresh(15);
  for(const wrong of ["1999-01-01","2099-01-01"]) assert.equal(await server.directoryRead("academies",wrong,load),null);
  delete process.env.DATABASE_URL;
  assert.equal(await server.directoryRead("academies",day,load),null);
  assert.equal(load.mock.callCount(),1);
});

// Use a real ON CONFLICT statement, without development or production settings.
async function fixture(t) {
  const pg=new PGlite();
  const env=process.env, clock=Date.now;
  const queries=[];
  t.after(async()=>{
    Date.now=clock;
    process.env=env;
    delete globalThis.sqlSpy;
    await pg.close();
  });
  await pg.exec(ddl);
  process.env={VERCEL_ENV:"production",DATABASE_URL:"fixture"};
  globalThis.sqlSpy=async(text,args)=>{
    queries.push(text.trim().split(/\s+/)[0]);
    return (await pg.query(text,args)).rows;
  };
  const day=(await pg.query("select (now() at time zone 'Asia/Seoul')::date::text as today")).rows[0].today;
  const start=Date.parse(day+"T00:00:00+09:00");
  let now=start+3_600_000;
  Date.now=()=>now;
  const id=name=>"public-directory-v1-"+name;
  const row=async name=>JSON.parse((await pg.query("select payload from local_refresh where id=$1",[id(name)])).rows[0].payload);
  const set=(name,value)=>pg.query(`insert into local_refresh (id,payload,updated_at)
    values ($1,$2,to_timestamp($3::double precision/1000))
    on conflict (id) do update set payload=excluded.payload, updated_at=excluded.updated_at`,
    [id(name),JSON.stringify(value),now]);
  return {day,queries,row,set,at:time=>{now=time},midnight:start+86_400_000};
}

const packed=value=>gzipSync(JSON.stringify(value)).toString("base64");
const partial=value=>value.partial;

test("v1 hit is read-only, then overdue success survives a failed refresh and a partial jobs retry",async t=>{
  const {day,queries,row,set,at}=await fixture(t);
  const before={items:["first","second"],partial:false};
  const original={day,expires:Date.now()+500,body:packed(before)};
  await set("jobs",original);
  const owner=await fresh("owner"), other=await fresh("other");
  const unexpected=t.mock.fn(async()=>{throw Error("unexpected scan")});
  const get=(instance,load=unexpected)=>instance.directoryRead("jobs",day,load,partial);
  assert.deepEqual(await get(owner),before);
  assert.deepEqual(await get(owner),before);
  assert.deepEqual(queries,["select"]);

  // The process cache must not outlive the source. Even a concurrent reader
  // on a different instance sees no false fresh response during the lease.
  at(original.expires);
  const start=Promise.withResolvers(), work=Promise.withResolvers();
  const refresh=get(owner,()=>{start.resolve();return work.promise});
  await start.promise;
  const pending=await row("jobs");
  assert.equal(pending.status,"refreshing");
  assert.equal(pending.attemptedAt,Date.now());
  assert.equal(pending.retryAt,Date.now()+2*3_600_000);
  assert.equal(pending.body,original.body);
  assert.equal(pending.count,2);
  assert.equal(await get(other),null);
  work.reject(Object.assign(Error("fixture-private"),{reason:"quota"}));
  await assert.rejects(refresh,/Public directory unavailable/);
  const failed=await row("jobs");
  assert.deepEqual(failed,{...pending,status:"error",reason:"quota"});
  assert.doesNotMatch(JSON.stringify(failed),/fixture-private|first|second/);
  at(failed.retryAt-1);
  const beforeRetry=queries.length;
  assert.equal(await get(other),null);
  assert.equal(await get(other),null);
  assert.equal(queries.length,beforeRetry+1);

  at(failed.retryAt);
  const some={items:["latest"],partial:true};
  assert.deepEqual(await get(owner,async()=>some),some);
  const mixed=await row("jobs");
  assert.equal(mixed.status,"partial");
  assert.equal(mixed.reason,"incomplete");
  assert.equal(mixed.body,original.body);
  assert.equal(mixed.expires,original.expires);
  assert.equal(mixed.successAt,pending.successAt);
  assert.equal(mixed.count,2);
  assert.equal(mixed.partialCount,1);
  assert.equal(mixed.partialExpires,mixed.retryAt);
  assert.deepEqual(await get(other),some);
  at(mixed.retryAt);
  const next={items:["replacement"],partial:false};
  assert.deepEqual(await get(owner,async()=>next),next);
  const full=await row("jobs");
  assert.equal(full.status,"ok");
  assert.equal(full.retryAt,0);
  assert.equal(full.successAt,Date.now());
  assert.equal(full.expires,Date.now()+6*3_600_000);
  assert.equal(full.count,1);
  assert.ok(!("partialBody" in full) && !("reason" in full));
  assert.deepEqual(await get(other),next);
  assert.equal(unexpected.mock.callCount(),0);
});

test("legacy leases, concurrent publish, lost ownership and the KST boundary all fail closed",async t=>{
  const {day,row,set,at,midnight}=await fixture(t);
  const server=await fresh("legacy"), rival=await fresh("rival");
  const unexpected=t.mock.fn(async()=>{throw Error("unexpected scan")});
  const legacy={items:[],partial:true};
  await set("jobs",{day,expires:Date.now()+500,body:packed(legacy)});
  assert.deepEqual(await server.directoryRead("jobs",day,unexpected,partial),legacy);
  await set("academies",{day,expires:Date.now()+500});
  assert.equal(await server.directoryRead("academies",day,unexpected),null);
  at(Date.now()+500);
  assert.deepEqual(await server.directoryRead("jobs",day,async()=>legacy,partial),legacy);
  const limited=await row("jobs");
  assert.equal(limited.status,"partial");
  assert.equal(limited.successAt,0);
  assert.ok(!("body" in limited));
  const start=Promise.withResolvers(), work=Promise.withResolvers();
  const run=(load)=>server.directoryRead("academies",day,load);
  const winner=run(()=>{start.resolve();return work.promise});
  await start.promise;
  const coalesced=run(unexpected);
  assert.equal(await rival.directoryRead("academies",day,unexpected),null);
  const value={items:["current"]};
  work.resolve(value);
  for (const response of await Promise.all([winner,coalesced])) assert.deepEqual(response,value);
  assert.deepEqual(await rival.directoryRead("academies",day,unexpected),value);
  assert.equal((await row("academies")).expires,Date.now()+12*3_600_000);

  // A superseded owner's completion must not escape via the local cache.
  const newer={day,expires:Date.now()+5_000,body:packed(value)};
  const result=await server.directoryRead("pay",day,async()=>{
    await set("pay",newer);
    return {items:["stale"]};
  });
  assert.deepEqual(result,value);
  assert.deepEqual(await row("pay"),newer);
  at(midnight-1000);
  const recovered=await server.directoryRead("jobs",day,async()=>value,partial);
  assert.deepEqual(recovered,value);
  assert.equal((await row("jobs")).expires,midnight);
  assert.equal(await server.directoryRead("pay",day,async()=>{at(midnight);return value}),null);
  assert.equal((await row("pay")).retryAt,midnight);
  assert.equal(await server.directoryRead("jobs",day,unexpected,partial),null);
  assert.equal(unexpected.mock.callCount(),0);
});

test("a failed load keeps its retry guard and never serializes arbitrary error or source text",async t=>{
  const {row,day,at}=await fixture(t);
  const instance=await fresh("redact");
  const fail=()=>instance.directoryRead("academies",day,async()=>{
    throw Object.assign(Error("fixture-private"),{reason:"user-supplied"});
  });
  await assert.rejects(fail(),/Public directory unavailable/);
  const failed=await row("academies");
  assert.equal(failed.reason,"load");
  assert.equal(failed.retryAt,Date.now()+4*3_600_000);
  assert.equal(failed.successAt,0);
  assert.ok(!("body" in failed));
  assert.doesNotMatch(JSON.stringify(failed),/user-supplied|fixture-private/);
  at(failed.retryAt);
  await assert.rejects(instance.directoryRead("academies",day,async()=>({items:["z".repeat(2_000_001)]})));
  const rejected=await row("academies");
  assert.equal(rejected.reason,"capacity");
  assert.ok(!("body" in rejected));
});

test("KST rollover keeps only the last successful timestamp, never yesterday's rows or a legacy partial/lease",async t=>{
  const {day,row,set,at}=await fixture(t);
  const now=Date.now(), prior=now-6*3_600_000;
  const yesterday=new Date(Date.parse(day)-86_400_000).toISOString().slice(0,10);
  const old={day:yesterday,expires:now+3_600_000};
  const body=packed({items:["yesterday"]});
  at(prior);
  await set("pay",{...old,body});
  await set("academies",{...old,body,status:"ok",successAt:prior-8400,count:1});
  await set("jobs",{...old,body:packed({items:[],partial:true})});
  await set("benefits",old);
  at(now);
  const server=await fresh("midnight");
  const fail=async()=>{throw Error("unavailable")};
  for (const [name,last] of [["pay",prior],["academies",prior-8400],["jobs",0],["benefits",0]]) {
    await assert.rejects(server.directoryRead(name,day,fail),/Public directory unavailable/);
    const state=await row(name);
    assert.equal(state.day,day);
    assert.equal(state.status,"error");
    assert.equal(state.successAt,last,name);
    assert.equal(state.count,0);
    assert.equal(state.expires,0);
    assert.ok(!("body" in state) && !("partialBody" in state));
    assert.equal(await (await fresh("tomorrow-"+name)).directoryRead(name,day,fail),null);
  }
});

test("검토본에서 폐기된 공고 번호만 이전하고 원본 장애와 재시작 뒤에도 이전 기한을 살리지 않는다",async t=>{
  const {day,row,at}=await fixture(t);
  const a=await fresh("job-review");
  const journal={edition:"2027-01-01",excluded:[]};
  const response=await a.directoryRead("jobs",day,async()=>{
    assert.equal(a.fallbackExpiry("jobs",day,Date.now()),Date.now()+60_000);
    journal.excluded.push("jobaba-123");
    return {items:[{id:"other"}],partial:false};
  },partial,journal);
  assert.doesNotMatch(JSON.stringify(response),/excluded|jobaba-123/);
  const saved=await row("jobs");
  assert.deepEqual(saved.jobReview,journal);
  at(saved.expires);
  const b=await fresh("job-review-restart");
  const empty={edition:"2027-01-01",excluded:[]};
  await assert.rejects(b.directoryRead("jobs",day,async()=>{
    assert.deepEqual(empty,journal);
    throw Error("unavailable");
  },partial,empty),/Public directory unavailable/);
  assert.deepEqual(b.currentJobReview(),journal);
  assert.equal(b.fallbackExpiry("jobs",day,Date.now()),(await row("jobs")).retryAt);
  assert.deepEqual((await row("jobs")).jobReview,journal);
  const c=await fresh("different-edition");
  const newer={edition:"2027-01-02",excluded:[]};
  assert.equal(await c.directoryRead("jobs",day,()=>assert.fail(),partial,newer),null);
  assert.deepEqual(c.currentJobReview().excluded,[]);
  assert.equal(c.currentJobReview("2099-02-01"),undefined);
  assert.equal(c.fallbackExpiry("jobs",day,Date.now()),(await row("jobs")).retryAt);
  assert.equal(c.fallbackExpiry("jobs","2099-02-01",Date.now()),Infinity);
});

test("철회 목록을 읽지 못하면 빈 검토본을 신뢰하지 않는다",async t=>{
  const {day}=await fixture(t);
  const a=await fresh("missing-journal");
  globalThis.sqlSpy=async()=>{throw Error("unavailable")};
  const task=a.directoryRead("jobs",day,()=>assert.fail(),partial,{edition:"2027-01-01",excluded:[]});
  assert.equal(a.currentJobReview(day),undefined);
  await assert.rejects(task,/Public directory unavailable/);
  assert.equal(a.currentJobReview(day),undefined);
});

test("검토본은 기관별로 대기 중 60초, 실패 시 허용 시각까지이며 완료본은 원래 만료를 지킨다",async t=>{
  const {day,at,row,midnight}=await fixture(t);
  const owner=await fresh("owner-202"), reader=await fresh("reader-202");
  for (const name of ["academies","pay","benefits"]) {
    const loading=Promise.withResolvers(), started=Promise.withResolvers();
    const calls=t.mock.fn(async()=>{started.resolve();return loading.promise});
    const pending=owner.directoryRead(name,day,calls);
    await started.promise;
    const before=Date.now();
    assert.equal(await reader.directoryRead(name,day,calls),null);
    for (const region of [owner,reader]) {
      assert.equal(region.fallbackExpiry(name,day,before),before+60_000);
      assert.equal(region.fallbackExpiry(name,"2099-04-02",before),Infinity);
    }
    const data={items:[{public:true}]};
    at(before+1_000);
    loading.resolve(data);
    const first=await pending;
    const expiry=(await row(name)).expires;
    assert.equal(owner.directoryExpiry(first),expiry);
    at(before+60_000);
    const next=await reader.directoryRead(name,day,calls);
    assert.deepEqual(next,data);
    assert.equal(reader.directoryExpiry(next),expiry);
    assert.ok(expiry<=midnight);
    assert.equal(calls.mock.callCount(),1);
  }
});
