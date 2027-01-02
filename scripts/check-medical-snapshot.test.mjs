// No production API, database or household location is used in this test.
import test from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { PGlite } from "@electric-sql/pglite";
const src=new URL("../src/",import.meta.url);
registerHooks({resolve(id,ctx,next) {
  if (!ctx.parentURL?.startsWith(src.href) || !(id.startsWith("@/") || id.startsWith("."))) return next(id,ctx);
  const stub=body=>({shortCircuit:true,url:"data:text/javascript,"+encodeURIComponent(body)});
  if (id==="@/lib/db") return stub("export const sql=(...args)=>globalThis.medSql(...args)");
  if (id==="@/lib/live/local-refresh") return stub("export function refreshedNotices(){return []}");
  const url=id.startsWith("@/")?new URL(id.slice(2),src):new URL(id,ctx.parentURL);
  if (url.pathname.endsWith(".json")) return {url:url.href,shortCircuit:true,importAttributes:{type:"json"}};
  return next(url.href+".ts",ctx);
}});
const read=name=>JSON.parse(readFileSync(new URL("../data/"+name,import.meta.url),"utf8"));
const clinic=read("clinics.json").items, pharmacy=read("pharmacies.json").items;
const { medicalPoint }=await import("../src/lib/live/medical-location.ts");
const { medicalHours,openState }=await import("../src/lib/live/hours.ts");
const { homeDistrict }=await import("../src/lib/home-candidate.ts");
const { nearbyAround }=await import("../src/lib/nearby.ts");
const { resolveSharedPlace }=await import("../src/lib/share-directory.ts");
const { shareCode }=await import("../src/lib/share.ts");
const { cleanMedical, publishMedical, readMedical, MEDICAL_TTL }=await import("../src/lib/live/medical-snapshot.ts");
const host="osan-twin.vercel.app";
const all=data=>[...data.others,...data.clinics,...data.pharmacies];

test("자정 양쪽이 0인 의료 슬롯은 미제공, 명시적인 24:00과 자정 마감은 유지",()=>{
  const day=new Date("2027-01-04T03:00:00+09:00");
  const ambiguous=pharmacy.find(item=>item.name==="언제나봄약국");
  assert.equal(openState(medicalHours({"1":"0000-0000"}),day).open,null);
  if (ambiguous?.hours["1"]==="0000-0000") assert.equal(openState(medicalHours(ambiguous.hours),day).open,null);
  assert.equal(openState(medicalHours({"1":"0000-2400"}),day).open,true);
  assert.equal(medicalHours({"1":"0900-0000"})["1"],"0900-0000");
});

test("NMC와 심평원 동일 기관·도로명 지점의 검토값만 반영하고 새 주소·새 좌표를 덮지 않는다",async()=>{
  const hira=read("facilities.geojson").features.filter(({properties:p})=>
    p.source_id==="15051059" && p.cs==="source" && p.prec==="exact" && p.reference_date==="2026-09-30");
  const key=s=>s.split(",")[0].replace(/\s/g,"");
  const base=await import("../src/lib/live/places.ts?local");
  const map=all(await base.getOpenPlaces());
  const near=(await nearbyAround(37.15,127.07,15000)).places;
  let changed=0;
  for (const [kind,rows,type] of [["clinic",clinic,"hospital_clinic"],["pharmacy",pharmacy,"pharmacy"]]) {
    for (const row of rows) {
      const p=medicalPoint(row);
      assert.ok(homeDistrict(p.lon,p.lat),row.name);
      const matches=hira.filter(({properties:m})=>m.t===type && key(m.n)===key(row.name) && key(m.addr)===key(row.addr));
      const coord=matches[0]?.geometry.coordinates;
      const expect=matches.length===1 && Math.hypot(111200*(row.lat-coord[1]),88700*(row.lon-coord[0]))>=200;
      assert.equal(p!==row,expect,row.name);
      if (!expect) continue;
      changed++;
      assert.deepEqual([p.lon,p.lat],coord);
      for (const edit of [{addr:row.addr+" 이전"},{id:"replacement"},{name:"다른 의원"},{lon:p.lon}]) {
        const next={...row,...edit};
        assert.equal(medicalPoint(next),next);
      }
      const entry=await resolveSharedPlace(shareCode(kind,row.id));
      for(const place of [map.find(v=>v.id===row.id),near.find(v=>v.id===row.id),entry?.place]) {
        assert.deepEqual([place?.lon,place?.lat],coord,row.id);
        assert.equal(place.addr,row.addr);
      }
    }
  }
  assert.equal(changed,15);
});

test("완전한 두 명부를 독립 저장하고 다음 서버·주변·공유에서 동일 시각을 읽는다",async t=>{
  const pg=new PGlite();
  await pg.exec("create table local_refresh(id text primary key,payload text not null,updated_at timestamptz not null)");
  const env={VERCEL:"1",VERCEL_ENV:"production",DATABASE_URL:"mock",OSAN_RELAY_TOKEN:"7".repeat(64)};
  const prev={...process.env};
  t.after(async()=>{
    for (const key of [...Object.keys(env),"DATA_PROXY_BASE"]) {
      if (prev[key]==null) delete process.env[key]; else process.env[key]=prev[key];
    }
    delete globalThis.medSql;
    await pg.close();
  });
  Object.assign(process.env,env);
  delete process.env.DATA_PROXY_BASE;
  const queries=[];
  globalThis.medSql=async(q,args)=>{
    queries.push(q);
    return (await pg.query(q,args)).rows;
  };
  const now=Date.parse("2027-01-03T23:30:00+09:00"), hour=3600000;
  t.mock.timers.enable({apis:["Date"],now});
  const origin=now-11*hour;
  const a=clinic.find(row=>row.id==="A2117337");
  const b=pharmacy.find(row=>row.id==="C2109323");
  const asRow=row=>({hpid:row.id,dutyName:row.name,dutyAddr:row.addr,wgs84Lat:row.lat,wgs84Lon:row.lon,
    dutyTel1:"031-000-0000",dutyTime1s:"0900",dutyTime1c:"1600",unlisted:"private-marker"});
  const upstream=t.mock.method(globalThis,"fetch",async(url,opts)=>{
    assert.equal(new URL(url).origin,"https://osan-twin-data.under-09.workers.dev");
    assert.ok(opts.headers.has("authorization"));
    const med=new URL(url).pathname==="/nmc/clinic";
    const attempt=Date.now()>=origin+MEDICAL_TTL;
    const item=asRow(med?a:b);
    if (med && attempt) Object.assign(item,{dutyAddr:"경기도 오산시 이전로 77",wgs84Lat:37.15,wgs84Lon:127.07});
    const totalCount=attempt && !med ? 2 : 1;
    return Response.json({response:{header:{resultCode:"00"},body:{pageNo:1,totalCount,items:{item}}}},
      {headers:{"X-Fetched-At":new Date(attempt?Date.now():origin).toISOString()}});
  });
  const first=await import("../src/lib/live/places.ts?first");
  const jobs=[];
  const list=()=>first.getOpenPlaces(host,job=>jobs.push(job()));
  const reads=await Promise.all(Array.from({length:20},list));
  await Promise.all(jobs);
  assert.equal(upstream.mock.callCount(),2);
  assert.equal(queries.filter(q=>q.startsWith("select")).length,1);
  for(const result of reads) {
    assert.equal(all(result).find(row=>row.id===a.id)?.checked_at,new Date(origin).toISOString());
    assert.equal(result.validUntil,now+900000);
  }
  const saved=await pg.query("select payload from local_refresh");
  assert.equal(saved.rows.length,2);
  for(const row of saved.rows) {
    const {body,count,at}=JSON.parse(row.payload);
    assert.equal(count,1);
    assert.equal(at,origin);
    const json=gunzipSync(Buffer.from(body,"base64")).toString("utf8");
    assert.doesNotMatch(json,/private-marker|serviceKey|unlisted|dist_m|open_now/);
  }
  const restart=await import("../src/lib/live/medical-snapshot.ts?new");
  const again=await Promise.all(Array.from({length:12},()=>restart.readMedical()));
  assert.equal(queries.filter(q=>q.startsWith("select")).length,2);
  assert.ok(again.every(r=>r.clinic?.items[0].id===a.id && r.pharmacy?.items[0].id===b.id));
  const fresh=await import("../src/lib/live/places.ts?second");
  assert.equal(await fresh.checkMedicalLists(),true);
  const result=await nearbyAround(37.15,127.07,15000);
  const nearby=result.places.find(row=>row.id===a.id);
  const code=shareCode("clinic",a.id);
  const share=await resolveSharedPlace(code);
  assert.equal(share.place.hours["1"],"0900-1600");
  assert.equal(share.place.checked_at,nearby.checked_at);
  assert.equal(nearby.checked_at,new Date(origin).toISOString());
  assert.equal(share.place.lat,medicalPoint(a).lat);
  assert.equal(nearby.lat,medicalPoint(a).lat);
  assert.equal(await resolveSharedPlace(shareCode("clinic",clinic[0].id)),undefined);
  t.mock.timers.tick(hour-5000);
  assert.equal((await list()).validUntil,origin+MEDICAL_TTL);
  assert.equal(upstream.mock.callCount(),2);
  t.mock.timers.tick(5000);
  const updated=await list();
  assert.equal(upstream.mock.callCount(),4);
  assert.equal(all(updated).find(p=>p.id===a.id)?.shareable,false);
  assert.equal(all(updated).find(p=>p.id===b.id)?.checked_at,new Date(origin).toISOString());
  assert.equal(await resolveSharedPlace(code),undefined,"moved address");
  assert.equal((await nearbyAround(37.15,127.07,15000)).places.find(row=>row.id===a.id)?.shareable,false);
  t.mock.timers.tick(15*60000);
  await list();
  assert.equal(upstream.mock.callCount(),5);
  assert.match(String(upstream.mock.calls.at(-1).arguments[0]),/pharmacy/);
  assert.equal(await fresh.checkMedicalLists(),false);
  await publishMedical("clinic",again[0].clinic);
  assert.equal((await readMedical()).clinic.items[0].addr,"경기도 오산시 이전로 77");
  const rejects={...again[0].pharmacy,items:[b,b]};
  assert.throws(()=>cleanMedical(rejects));
  const clean=cleanMedical({...rejects,items:[{...b,tel:"010-0000-0000",hidden:"private-marker"}]});
  assert.doesNotMatch(JSON.stringify(clean),/010-0000|private-marker/);
  process.env.VERCEL_ENV="preview";
  assert.deepEqual(await readMedical(),{});
  const before=queries.length;
  await publishMedical("pharmacy",again[0].pharmacy);
  assert.equal(queries.length,before);
});

test("느린 중계는 먼저 화면을 열고 수집 완료 뒤 1분 안에 교체한다",async t=>{
  const env={VERCEL:"1",VERCEL_ENV:"production",OSAN_RELAY_TOKEN:"2".repeat(64)};
  const prev={...process.env};
  t.after(()=>{
    for (const key of [...Object.keys(env),"DATA_PROXY_BASE","DATABASE_URL"]) {
      if (prev[key]==null) delete process.env[key]; else process.env[key]=prev[key];
    }
  });
  Object.assign(process.env,env);
  delete process.env.DATA_PROXY_BASE;
  delete process.env.DATABASE_URL;
  const now=Date.parse("2027-01-04T23:59:40+09:00");
  t.mock.timers.enable({apis:["Date"],now});
  const {getOpenPlaces}=await import("../src/lib/live/places.ts?slow");
  const upstream=[];
  t.mock.method(globalThis,"fetch",url=>new Promise(resolve=>upstream.push(()=>{
    const id=new URL(url).pathname.endsWith("clinic")?"hospital":"drugstore";
    const item={hpid:id,dutyName:"시설",dutyAddr:"경기도 오산시",wgs84Lat:37.15,wgs84Lon:127.07,dutyTime1s:"0000",dutyTime1c:"0000"};
    resolve(Response.json({response:{body:{totalCount:1,items:{item}}}},{headers:{"X-Fetched-At":new Date().toISOString()}}));
  })));
  const jobs=[];
  const read=()=>getOpenPlaces(host,job=>jobs.push(job()));
  const pending=await Promise.all([read(),read(),read()]);
  assert.equal(upstream.length,2);
  assert.equal(jobs.length,1);
  assert.ok(pending.every(row=>row.validUntil===now+60000 && all(row).length>=300));
  t.mock.timers.tick(30000);
  for (const finish of upstream) finish();
  await Promise.all(jobs);
  const live=await read();
  assert.ok(all(live).some(p=>p.id==="hospital" && p.checked_at===new Date().toISOString()));
  assert.equal(live.validUntil,Date.now()+15*60000);
  assert.equal(upstream.length,2);
});
