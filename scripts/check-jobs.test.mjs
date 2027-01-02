// node --experimental-strip-types --test scripts/check-jobs.test.mjs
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
const {verifiedJobs}=await import("../src/lib/verified-jobs.ts");
const {currentJobs,validWhen}=await import("../src/lib/jobs.ts");
const {jobabaFeed,jobabaJob,jobabaRows}=await import("../src/lib/live/jobaba.ts");
const {workplaceFor}=await import("../src/lib/job-locations.ts");
const {GET:jobsRoute}=await import("../src/app/api/jobs/route.ts");
const GET=(query="")=>jobsRoute(new Request("https://example.invalid/api/jobs"+query));
const listed=when=>currentJobs(verifiedJobs,[],Date.parse(when+"+09:00"));
const row=(t,id)=>listed(t).find(r=>r.job.id===id);

test("공고별 기관·원문·접수처·자격을 대조하고 게시일과 접수일을 구분한다",()=>{
  assert.ok(verifiedJobs.length>=12);
  assert.equal(new Set(verifiedJobs.map(j=>j.id)).size,verifiedJobs.length);
  assert.equal(new Set(verifiedJobs.map(j=>j.url)).size,verifiedJobs.length);
  for(const job of verifiedJobs){
    assert.ok([job.posted,job.start,job.end].every(validWhen));
    assert.ok(job.start>=job.posted && job.start.slice(0,10)<=job.end);
    assert.ok(job.method && job.place && job.work);
    for(const link of [job.url,job.apply].filter(Boolean)){
      const url=new URL(link);
      assert.equal(url.protocol,"https:");
      assert.match(url.hostname,/^(www\.osan\.go\.kr|www\.osan\.ac\.kr|www\.goe\.go\.kr|apply\.jobaba\.net|gyeonggi\.childcare\.go\.kr)$/);
    }
  }
  const jan=listed("2027-01-01T19:00:00");
  assert.equal(jan[0].job.id,"osan-u-99");
  assert.deepEqual(jan.filter(j=>j.upcoming).map(j=>j.job.id),["city-53770"]);
  assert.equal(jan.filter(j=>j.job.end==="2027-01-04T18:00").length,3);
  assert.equal(row("2027-01-04T17:59:59","city-53694").upcoming,false);
  assert.equal(row("2027-01-04T18:00:00","city-53694"),undefined);
  assert.equal(row("2027-01-06T08:59:59","city-53770").upcoming,true);
  assert.equal(row("2027-01-06T09:00:00","city-53770").upcoming,false);
  assert.equal(row("2027-01-07T23:59:59","osan-hs-70564").job.end,"2027-01-07");
  assert.equal(row("2027-01-08T00:00:00","osan-hs-70564"),undefined);
  assert.deepEqual(listed("2027-03-01T00:00"),[]);
});

test("확인한 공고가 우선하며 마감된 항목은 재등장하지 않는다",()=>{
  const job=verifiedJobs.find(j=>j.id==="city-53693");
  const older={...job,title:"근로자 모집",end:"2027-02-01"};
  assert.equal(currentJobs([job],[older],Date.parse("2027-01-01"))[0].job,job);
  assert.equal(currentJobs([job],[older],Date.parse("2027-01-06")).length,0);
});
const sample={ENTRPRS_NM:"우리기업",PBANC_CONT:"물류",WORK_REGION_CD_CONT:"4137",WORK_REGION_CONT:"오산시",
  RCPT_BGNG_DE:"20261220",RCPT_END_DE:"20270111",SALARY_COND:"월급 241만원 ~ 241만원",URL:"https://job.gg.go.kr/empmn/jobEntDtl.do?seq=83811"};
const table="GGJOBABARECRUSTM";
const reference="2027-01-01";
const epoch=Date.parse("2027-01-01T20:00:00+09:00");
const ok=(row={})=>jobabaJob(table,{...sample,...row},reference);
const save=process.env.GG_OPENAPI_KEY;
const restore=()=>{if(save==null)delete process.env.GG_OPENAPI_KEY;else process.env.GG_OPENAPI_KEY=save};

test("오산시 근무 코드와 명칭이 일치하고 접수 기간과 링크가 분명한 공고만 받는다",()=>{
  assert.equal(ok().pay,"월급 241만원");
  assert.equal(ok().posted,undefined);
  for(const row of [
    {WORK_REGION_CD_CONT:"4137,4146"},{WORK_REGION_CONT:"용인시"},{WORK_REGION_CONT:"오산시,평택시"},
    {RCPT_END_DE:"29991231"},{RCPT_BGNG_DE:"20270231"},{RCPT_END_DE:"20261230"},
    {URL:"https://job.gg.go.kr.evil.test/empmn/jobEntDtl.do?seq=83811"},{URL:"https://other@job.gg.go.kr/empmn/jobEntDtl.do?seq=83811"},
    {PBANC_CONT:"조리 (화성)"},{PBANC_CONT:"합격자 발표"},{PBANC_CONT:"010-1234-0000"},
  ])assert.equal(ok(row),undefined);
  assert.equal(ok({SALARY_COND:"1800만원 ~ 2300만원"}).pay,undefined);
  assert.equal(ok({EMPLMNT_PSNCNT:0}).count,undefined);
  const work=ok({ENTRPRS_NM:"(주)오산교통",URL:"http://www.work.go.kr/empInfo/empInfoSrch/detail/empDetailAuthView.do?wantedAuthNo=K180622612010018"});
  assert.equal(new URL(work.url).origin,"https://job.gg.go.kr");
  assert.equal(new URL(work.url).searchParams.get("schTxt"),"오산교통");
  assert.ok(work.jobaba.viaSearch);
  assert.throws(()=>jobabaRows(table,{RESULT:{CODE:"ERROR-290"}}));
  assert.throws(()=>jobabaRows(table,{}));
});
test("공식 자료의 동일 공고를 1건으로 합치고 원래 시청의 정밀한 시각을 유지한다",async()=>{
  delete process.env.GG_OPENAPI_KEY;
  try {
    const data=await jobabaFeed(epoch);
    assert.equal(data.jobaba.mode,"export");
    const imported=currentJobs([],data.items,epoch);
    assert.equal(imported.length,22);
    assert.equal(imported.filter(r=>r.job.category==="민간").length,21);
    assert.equal(imported.filter(r=>r.job.jobaba.viaSearch).length,19);
    assert.equal(imported.filter(r=>workplaceFor(r.job.id)).length,6);
    for(const {job} of imported)assert.equal(new URL(job.url).origin,"https://job.gg.go.kr");
    const all=currentJobs(verifiedJobs,data.items,epoch);
    assert.equal(all.filter(r=>r.job.title.includes("홍익일자리")).length,1);
    assert.equal(all.length,34);
    assert.equal(currentJobs([],data.items,Date.parse("2027-01-05T00:00:00+09:00")).some(j=>j.job.end==="2027-01-04"),false);
    assert.equal((await jobabaFeed(epoch+14*86400000)).items.length,0);
  }finally{restore()}
});
test("인증 전에는 외부 호출이 없고, 인증 후 공식 API에만 묶어 요청한다",async()=>{
  const realFetch=global.fetch,realNow=Date.now;
  const calls=[];
  Date.now=()=>epoch;
  global.fetch=async (url,options)=>{
    const u=new URL(url);
    calls.push(u.pathname);
    assert.equal(options.headers.Accept,"*/*");
    assert.equal(options.cache,"no-store");
    assert.equal(options.redirect,"error");
    assert.equal(u.origin,"https://openapi.gg.go.kr");
    assert.equal(u.searchParams.get("KEY"),"test-fixture");
    assert.equal(u.searchParams.get("Type"),"json");
    if(u.pathname!=="/"+table)return new Response("blocked",{status:401});
    return new Response(JSON.stringify({[table]:[{head:[{list_total_count:2},{RESULT:{CODE:"INFO-000"}}]},{row:[sample,sample]}]}),{headers:{"Content-Type":"text/html;charset=UTF-8"}});
  };
  try {
    delete process.env.GG_OPENAPI_KEY;
    const offline=await GET();
    assert.equal((await offline.json()).items.length,34);
    assert.equal(calls.length,0);
    process.env.GG_OPENAPI_KEY="test-fixture";
    assert.equal((await GET("?x=1")).status,400);
    assert.equal(calls.length,0);
    const result=await Promise.all([GET(),GET(),GET()]);
    const data=await result[0].json();
    assert.equal(data.partial,true);
    assert.equal(data.items.length,35);
    assert.deepEqual([data.jobaba.enterprise,data.jobaba.government,data.jobaba.received],["complete","unavailable",1]);
    assert.equal(data.items.find(j=>j.id==="jobaba-83811").jobaba.checkedAt,new Date(epoch).toISOString());
    assert.equal(data.items.find(j=>j.id==="jobaba-94152").jobaba.checkedAt,undefined);
    assert.equal(data.items.filter(j=>j.id==="jobaba-83811").length,1);
    assert.ok(data.items.some(j=>j.id==="jobaba-94152"));
    assert.doesNotMatch(JSON.stringify(data),/test-fixture|www.work.go.kr|api=232/);
    assert.deepEqual(calls,["/GGJOBABARECRUSTM","/JobFndtnPublJob"]);
    assert.match(result[0].headers.get("CDN-Cache-Control"),/s-maxage=300/);
    assert.equal(data.checkedAt,new Date(epoch).toISOString());
    Date.now=()=>epoch+7000;
    assert.equal((await (await GET()).json()).checkedAt,data.checkedAt);
    assert.equal(calls.length,2);
  }finally{global.fetch=realFetch;Date.now=realNow;restore()}
});

const {deadlineWeek,jobTiming,jobImage}=await import("../src/lib/job-view.ts");
test("마감 그래프는 서울의 오늘부터 7일, 접수 예정인 공고는 개시일부터 계산한다",()=>{
  const snapshot=listed("2027-01-01T20:00");
  const first=deadlineWeek(snapshot,"2027-01-01");
  assert.deepEqual(first.map(d=>d.count),[0,0,1,3,0,0,1]);
  assert.equal(first[0].name,"금");
  assert.equal(first[6].date,"2027-01-07");
  assert.equal(new Set(snapshot.map(e=>jobImage(e.job))).size>=5,true);
  const river=snapshot.find(e=>e.job.id==="city-53770");
  assert.equal(deadlineWeek([river],"2027-01-05").some(d=>d.count),false);
  assert.equal(jobTiming(river,"2027-01-01").label,"접수 예정");
  assert.equal(jobTiming(river,"2027-01-05").label,"내일 접수 시작");
  const end=listed("2027-01-04T18:00");
  assert.equal(deadlineWeek(end,"2027-01-04")[0].count,0);
  const across=deadlineWeek(snapshot,"2026-12-31");
  assert.equal(across[1].date,"2027-01-01");
  const teacher=snapshot.find(e=>e.job.id==="osan-hs-70564");
  assert.equal(jobTiming(teacher,"2027-01-06").stamp,"1/7");
  assert.equal(jobTiming(teacher,"2027-01-07").label,"오늘 마감");
  assert.equal(jobTiming(teacher,"2027-01-06").label,"내일 마감");
  assert.equal(deadlineWeek(snapshot,"2027-01-07")[0].count,1);
});

test("검토본 유효기간은 한국 자정에 끝나며 API 공고는 조회일을 넘기지 않는다",()=>{
  const expiry=Date.parse("2027-01-15T00:00:00+09:00");
  const active=ok({RCPT_END_DE:"20270220"});
  assert.equal(currentJobs([],[active],expiry-1).length,1);
  assert.equal(currentJobs([],[active],expiry).length,0);
  active.jobaba.checkedAt=new Date(epoch).toISOString();
  const tomorrow=Date.parse("2027-01-02T00:00:00+09:00");
  assert.equal(currentJobs([],[active],tomorrow-1).length,1);
  assert.equal(currentJobs([],[active],tomorrow).length,0);
});

test("일찍 끝나거나 취소된 공고는 보관본에서도 제외한다. 공공 두 번째 페이지 누락은 전체로 처리하지 않는다",async t=>{
  const {default:archive}=await import("../src/lib/live/jobaba-open.json",{with:{type:"json"}});
  const day="2027-01-02", at=Date.parse(day+"T08:00:00+09:00");
  t.mock.timers.enable({apis:["Date"],now:at});
  const original=process.env;
  process.env={GG_OPENAPI_KEY:"fixture-jobs"};
  delete globalThis.osanOriginLanes;
  t.after(()=>{process.env=original;delete globalThis.osanOriginLanes});
  const [closed,cancelled,valid]=archive[table];
  let requests=0;
  t.mock.method(globalThis,"fetch",async input=>{
    const u=new URL(input),name=u.pathname.slice(1),page=Number(u.searchParams.get("pIndex"));
    requests++;
    if(page===2)return Response.json({RESULT:{CODE:"INFO-200"}});
    const row=name===table?[{...closed,RCPT_END_DE:"20270101"},
      {...cancelled,PBANC_CONT:"채용 취소"},valid,valid]:Array.from({length:1000},()=>({PBLANC_TITLE:"[수원시] 모집"}));
    return Response.json({[name]:[{head:[{list_total_count:name===table?4:1001},{RESULT:{CODE:"INFO-000"}}]},{row}]});
  });
  const review={edition:archive.date,excluded:[]};
  const data=await jobabaFeed(at,false,review);
  assert.equal(requests,3);
  const fallback=await jobabaFeed(at,true,review);
  const older=fallback.items.map(job=>job.id);
  assert.ok(!older.includes("jobaba-K180012612210064") && !older.includes("jobaba-K180012612210066"));
  assert.ok(older.includes("jobaba-K180522612140056"));
  assert.doesNotMatch(JSON.stringify(data),/excluded|jobReview/);
  assert.equal(data.partial,true);
  assert.equal(data.jobaba.government,"partial");
  assert.equal(data.jobaba.received,1);
  const ids=data.items.map(j=>j.id);
  assert.equal(new Set(ids).size,ids.length);
  assert.ok(!ids.includes("jobaba-K180012612210064"));
  assert.ok(!ids.includes("jobaba-K180012612210066"));
  assert.ok(ids.includes("jobaba-K180522612140056"));
  assert.ok(ids.includes("jobaba-94152"));
  assert.ok(ids.length>5);
});

test("제목을 다듬기 전에 철회·조기마감 표시를 읽고 조건부 문구는 살린다",async()=>{
  const {default:archive}=await import("../src/lib/live/jobaba-open.json",{with:{type:"json"}});
  const row=archive[table][0];
  const parse=title=>jobabaJob(table,{...row,PBANC_CONT:title},archive.date);
  assert.ok(parse(row.PBANC_CONT));
  for(const status of ["[공고 철회]","[채용 취 소]","[접수 조기마감]","[모집 종료]","【채용마감】","(마감)"])
    assert.equal(parse(status+row.PBANC_CONT),undefined,status);
  assert.equal(parse(row.PBANC_CONT+" 접수 종료되었습니다."),undefined);
  for(const condition of ["채용 시 마감","조기 마감 가능","[채용시마감]","[마감 임박]"])
    assert.ok(parse(row.PBANC_CONT+" "+condition),condition);
});

test("동일 번호의 마감일이 역순으로 오거나 철회된 경우 보관본으로 되살리지 않는다",async t=>{
  const {default:archive}=await import("../src/lib/live/jobaba-open.json",{with:{type:"json"}});
  const day="2027-01-02", at=Date.parse(day+"T16:00:00+09:00");
  t.mock.timers.enable({apis:["Date"],now:at});
  const env=process.env;
  process.env={GG_OPENAPI_KEY:"fixture-jobs"};
  delete globalThis.osanOriginLanes;
  t.after(()=>{process.env=env;delete globalThis.osanOriginLanes});
  const [one,two,three]=archive[table];
  const changed=row=>({...row,RCPT_END_DE:"20270102"});
  const row=[changed(one),one,two,changed(two),three,{...three,PBANC_CONT:"[공고 철회] "+three.PBANC_CONT}];
  const expired=[one,two,three].map(r=>jobabaJob(table,r,day).id);
  // Use independent reviewed inputs and skip the production quota backend.
  const mock=t.mock.method(globalThis,"fetch",async input=>new URL(input).pathname.slice(1)===table ?
    Response.json({[table]:[{head:[{list_total_count:row.length},{RESULT:{CODE:"INFO-000"}}]},{row}]}):
    Response.json({RESULT:{CODE:"INFO-200"}}));
  const review={edition:archive.date,excluded:[]};
  const data=await jobabaFeed(at,false,review);
  assert.equal(mock.mock.callCount(),2);
  const fallback=await jobabaFeed(at+86400_000,true,review);
  for (const id of expired) {
    assert.ok(!data.items.some(j=>j.id===id));
    assert.ok(!fallback.items.some(j=>j.id===id));
    assert.ok(review.excluded.includes(id));
  }
  assert.ok(data.items.length>0 && fallback.items.length>0);
});
