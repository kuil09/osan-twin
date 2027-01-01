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
const {cityNotice,cityHiring,currentJobs,validWhen}=await import("../src/lib/jobs.ts");
const {cityCandidates,cityApplication}=await import("../src/lib/live/city-jobs.ts");
const {GET}=await import("../src/app/api/jobs/route.ts");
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

const tr=(title="오산시 기간제근로자 모집",link=cityNotice("12345"))=>
  `<tr><td class="taL list_tit"><a data-action="${link}">${title}</a></td><td class="list_date">2026-12-31</td></tr>`;
const html=s=>`<div class="view_cont">${s}</div>`;
const listing=cityCandidates(tr(),"2027-01-01")[0];
test("공고 기간, 근무 기간, 합격자·면접·타 지역·개인정보·외부 링크를 자동 공고로 오인하지 않는다",()=>{
  assert.equal(listing.id,"city-12345");
  assert.throws(()=>cityCandidates("<html>error","2027-01-01"));
  for(const t of ["채용 최종 합 격 자 안내","기간제 모집 결과","오산시 채용 면접 안내","교육생 모집","평택시 기간제 모집","기간제 직원 모집 010-0000-1111","채용 공고 취소"]) {
    assert.equal(cityCandidates(tr(t),"2027-01-01").length,0);
  }
  assert.equal(cityCandidates(tr(undefined,cityNotice("12").replace("www.osan.go.kr","example.org")),"2027-01-01").length,0);
  assert.equal(cityCandidates(tr(),"2027-04-01").length,0);
  for(const s of ["공고기간: 2027.1.1.~1.12. 근무기간: 2027.3.1.~2027.6.30.","접수기간: 2027.2.30.~3.5.","접수기간: 2027.1.2.~1.4. 선착순","접수기간: 2027.1.7.~1.3."]) {
    assert.equal(cityApplication(listing,html(s)),undefined);
  }
});
test("접수기간의 생략된 연도와 별도로 적힌 창구 마감시간을 해석한다",()=>{
  const parsed=cityApplication(listing,html("공고기간: 2026.12.31.~2027.1.8. 접수기간: 2027. 1. 6.(수) ~ 1. 8.(금) 18:00까지 ※ 접수처: 일자리센터 ※ 접수시간: 09:00~18:00"));
  assert.equal(parsed.start,"2027-01-06T09:00");
  assert.equal(parsed.end,"2027-01-08T18:00");
  const limited=cityApplication(listing,html("접수기간: 2026.12.31.(목) ~ 2027.1.1.(금) 접수방법 : 근무시간(월~금, 09:00~18:00) 내 직접 신청"));
  assert.equal(limited.end,"2027-01-01T18:00");
  assert.equal(currentJobs([], [limited],Date.parse("2027-01-01T09:01:00Z")).length,0);
});
test("확인한 공고가 우선하며 마감된 항목은 재등장하지 않는다",()=>{
  const job=verifiedJobs.find(j=>j.id==="city-53693");
  const older={...job,title:"근로자 모집",end:"2027-02-01"};
  assert.equal(currentJobs([job],[older],Date.parse("2027-01-01"))[0].job,job);
  assert.equal(currentJobs([job],[older],Date.parse("2027-01-06")).length,0);
});
test("오산시 공고를 묶어 조회하고 수집 오류에도 검증한 공고는 유지한다",async()=>{
  const realFetch=global.fetch;
  const calls=[];
  global.fetch=async url=>{
    calls.push(url);
    if(url===cityHiring) return new Response(tr(undefined,cityNotice("53693"))+tr(),{headers:{"Content-Type":"text/html"}});
    throw Error("offline");
  };
  try {
    const realNow=Date.now;
    const originalDate=Date;
    global.Date=class extends originalDate {
      constructor(...args){super(...(args.length?args:[originalDate.parse("2027-01-01T09:05:00Z")]))}
      static now(){return originalDate.parse("2027-01-01T09:05:00Z")}
    };
    try {
      const result=await Promise.all([GET(),GET(),GET()]);
      const data=await result[0].json();
      assert.equal(data.partial,true);
      assert.ok(data.items.length>=12);
      assert.deepEqual(calls,[cityHiring,cityNotice("12345")]);
      assert.match(result[0].headers.get("CDN-Cache-Control"),/s-maxage=/);
    }finally{global.Date=originalDate;assert.equal(Date.now,realNow)}
  }finally{global.fetch=realFetch}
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
