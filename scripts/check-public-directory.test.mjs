// node --experimental-strip-types --test scripts/check-public-directory.test.mjs
import test from "node:test";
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
  const slow=Promise.withResolvers();
  const answer=fast(slow.promise,true);
  t.mock.timers.tick(650);
  assert.equal(await answer,null);
  assert.equal(work.length,1);
  slow.resolve({ok:true});
  await work[0]();
  assert.equal(await fast(Promise.resolve(9),true),9);
  assert.equal(await fast(Promise.reject(Error("closed")),false),null);
  assert.equal(work.length,1);
});

test("six servers share one scan and the last permitted date, with cooldown on failure and no plaintext response",async t=>{
  const pg=new PGlite();
  await pg.exec(ddl);
  const env=process.env;
  process.env={...env,VERCEL_ENV:"production",DATABASE_URL:"fixture"};
  globalThis.sqlSpy=async(text,args)=>(await pg.query(text,args)).rows;
  t.after(async()=>{process.env=env;delete globalThis.sqlSpy;await pg.close()});
  const day=(await pg.query("select (now() at time zone 'Asia/Seoul')::date::text as today")).rows[0].today;
  const load=t.mock.fn(async()=>({items:[{name:"테스트 1234"}]}));
  const servers=await Promise.all(Array.from({length:6},(_,i)=>fresh(i+1)));
  const run=(s,f=load)=>s.directoryRead("pay",day,f);
  const responses=await Promise.all(servers.map(s=>run(s)));
  assert.equal(load.mock.callCount(),1);
  assert.ok(responses.some(Boolean));
  assert.ok(responses.every(r=>r==null||r.items[0].name==="테스트 1234"));
  assert.deepEqual(await run(await fresh(9)),{items:[{name:"테스트 1234"}]});
  const [{payload}]=(await pg.query("select payload from local_refresh where id='public-directory-v1-pay'")).rows;
  assert.equal(payload.includes("테스트"),false);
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
