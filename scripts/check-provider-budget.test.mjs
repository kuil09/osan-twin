// No network or live database. Exercise the real PostgreSQL upsert across
// isolated module instances, including contention for the last permit.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { PGlite } from "@electric-sql/pglite";

const moduleUrl = new URL("../src/lib/live/provider-budget.ts",import.meta.url);
const fake = "data:text/javascript,"+encodeURIComponent("export const sql=(...a)=>globalThis.fakeSQL(...a)");
registerHooks({ resolve(spec,context,next) {
  if (spec==="@/lib/db") return {url:fake,shortCircuit:true};
  if (spec==="./provider-budget") return {url:moduleUrl.href,shortCircuit:true};
  return next(spec,context);
}});
const fresh = id => import(moduleUrl.href+"?lane="+id);
const day = when => Math.floor((when+9*3600_000)/86400_000);
const ddl=await readFile(new URL("../migrations/002_local_refresh.sql",import.meta.url),"utf8");

test("a cold fleet spends one KST allowance, rejects stale writes and preserves Retry-After",async t=>{
  const pg=new PGlite();
  await pg.exec(ddl);
  let writes=0;
  globalThis.fakeSQL=async (text,args)=>{
    if (text.includes("insert into")) writes++;
    return (await pg.query(text,args)).rows;
  };
  t.after(async()=>{delete globalThis.fakeSQL;await pg.close()});
  const now=Date.now();
  const lanes=await Promise.all(Array.from({length:6},(_,i)=>fresh("db"+i)));
  const a=lanes[0];
  assert.equal(a.nextSeoulMidnight(Date.parse("2027-01-31T14:59:59Z")),Date.parse("2027-01-31T15:00:00Z"));
  assert.equal(a.nextSeoulMidnight(Date.parse("2027-01-31T15:00:00Z")),Date.parse("2027-02-01T15:00:00Z"));
  const outcomes=await Promise.allSettled(Array.from({length:120},(_,i)=>lanes[i%6].claimOrigin("gov24",false)));
  assert.equal(outcomes.filter(r=>r.status==="fulfilled").length,54);
  for (const r of outcomes.filter(r=>r.status==="rejected")) assert.equal(r.reason.until,a.nextSeoulMidnight(now));
  const blocked=writes;
  assert.ok(blocked<=24);
  await assert.rejects(a.claimOrigin("gov24",false));
  assert.equal(writes,blocked);
  const use = async provider=>(await pg.query("select payload::jsonb as v from local_refresh where id=$1",["origin-budget-v1-"+provider])).rows[0].v;
  assert.deepEqual(await use("gov24"),{used:54,day:day(now),until:0});
  await pg.query("insert into local_refresh(id,payload) values($1,$2)",["origin-budget-v1-gg",JSON.stringify({day:day(now)-1,used:240,until:0})]);
  await Promise.all([a.claimOrigin("gg",true),a.claimOrigin("gg",true)]);
  assert.equal((await use("gg")).used,4);
  const deadline=now+3600_000;
  await a.holdOrigin("gg",deadline);
  await lanes[1].holdOrigin("gg",deadline-10_000);
  await assert.rejects(lanes[2].claimOrigin("gg",true),e=>e.until===deadline);
  assert.equal((await use("gg")).used,4);
  await assert.rejects(a.claimOrigin("gg",true));
  await pg.query("insert into local_refresh(id,payload) values($1,$2)",["origin-budget-v1-neis",JSON.stringify({day:day(now),used:899,until:0})]);
  const last=await Promise.allSettled(lanes.map(l=>l.claimOrigin("neis",true)));
  assert.equal(last.filter(v=>v.status==="fulfilled").length,1);
  assert.equal((await use("neis")).used,900);
  await pg.query("update local_refresh set payload=$1 where id=$2",[JSON.stringify({day:day(now)+1,used:31,until:0}),"origin-budget-v1-neis"]);
  await assert.rejects((await fresh("lagging")).claimOrigin("neis",false));
  assert.equal((await use("neis")).used,31);
});

test("no production fetch before the grant, no request on SQL failure, and no URL or identity stored",async t=>{
  const {providerJson,blockedUntil}=await import("../src/lib/live/provider-request.ts");
  const saved={...process.env};
  const calls=[];
  let count=0;
  const original=globalThis.fetch;
  t.after(()=>{globalThis.fetch=original;delete globalThis.fakeSQL;delete globalThis.osanOriginLanes;
    for(const k of ["DATABASE_URL","VERCEL_ENV"]) { if(k in saved)process.env[k]=saved[k];else delete process.env[k]; }
  });
  process.env.VERCEL_ENV="production";
  delete process.env.DATABASE_URL;
  globalThis.fetch=async()=>{count++;return Response.json({RESULT:{CODE:"ERROR-337"}})};
  const send=()=>providerJson("neis","SchoolSchedule","https://example.invalid/private?token=fixture",{});
  await assert.rejects(send());assert.equal(count,0);
  process.env.DATABASE_URL="no-connection";
  delete globalThis.osanOriginLanes;
  globalThis.fakeSQL=async()=>{throw Error("private db failure")};
  await assert.rejects(send(),/Origin|Provider unavailable/);assert.equal(count,0);
  delete globalThis.osanOriginLanes;
  globalThis.fakeSQL=async(text,args)=>{calls.push(args);return [{id:args[0]}]};
  // A provider with a successful reservation is isolated from the failed store lane.
  await assert.rejects(providerJson("gg","GGJOBABARECRUSTM","https://example.invalid/private?token=fixture",{}));
  assert.equal(count,1);
  assert.equal(calls.length,2);
  assert.equal(calls[0][0],"origin-budget-v1-gg");
  assert.doesNotMatch(JSON.stringify(calls),/token|private|SchoolSchedule|fixture|JOBABA|example/);
  const limit=blockedUntil("gg");
  const midnight=(await fresh("date")).nextSeoulMidnight(Date.now());
  assert.ok(limit>=midnight && limit<=midnight+1000);
  await assert.rejects(providerJson("gg","RegionMnyFacltStus","https://example.invalid",{}));
  assert.equal(count,1);
});
