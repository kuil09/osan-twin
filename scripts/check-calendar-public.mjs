// node scripts/check-calendar-public.mjs http://localhost:3388
// Exercise the public calendar against the packaged event feed. Never query for real user addresses.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdir, readFile } from "node:fs/promises";
const base=new URL(process.argv[2] ?? "http://localhost:3000").origin;
const out=process.env.SHOT_DIR;
if(out) await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try {
  const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:"Asia/Seoul",
    hasTouch:true,isMobile:true,serviceWorkers:"block",reducedMotion:"reduce"});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(12000);
  await page.clock.setFixedTime(new Date("2026-12-31T12:10:00+09:00"));
  await page.addInitScript(()=>localStorage.setItem("osan-home",JSON.stringify({
    name:"우리집",lat:37.159429,lon:127.076737,dong:"중앙동",address:"경기도 오산시"
  })));
  await page.route("**/*",async r=>{
    const u=new URL(r.request().url());
    if(u.origin!==base) return r.abort();
    if(!u.pathname.startsWith("/api/") || u.pathname.startsWith("/api/data/") || u.pathname==="/api/nearby") return r.continue();
    return r.fulfill({status:503,json:{}});
  });
  const sheet=page.locator(".detail-sheet");
  const day=d=>sheet.locator('[data-day="2027-01-'+d+'"]');
  const date=page.locator(".cal-selected");
  const find=(el,text)=>el.locator("button.cal-row").filter({hasText:text});
  const section=name=>page.getByRole("button",{name,exact:true}).first().click();
  const shot=async label=>{if(out)await page.screenshot({path:out+"/"+label+".png",animations:"disabled"})};
  const save=async(label,time)=>{
    const wait=page.waitForEvent("download");
    await sheet.getByRole("button",{name:label}).click();
    const file=await wait;
    const ics=await readFile(await file.path(),"utf8");
    assert.ok(ics.includes("DTSTART:"+time));
    await file.delete();
  };
  await page.goto(base,{waitUntil:"domcontentloaded"});
  await section("행사·공지");
  await section("다음 달");
  const pool=find(date,"오산스포츠센터 1월 휴관일");
  await pool.waitFor();
  assert.match(await date.innerText(),/세교복지타운 수영장/);
  assert.match(await date.innerText(),/재개관 예정/);
  await date.scrollIntoViewIfNeeded();
  await shot("new-year");
  await pool.click();
  await sheet.locator(".life-content").waitFor();
  assert.match(await sheet.innerText(),/휴관 2027\.01\.01 · 2027\.01\.03 · 2027\.01\.17/);
  await shot("closures");
  await page.goBack();
  await day("04").click();
  const course=find(date,"겨울방학 수영 특강");
  assert.match(await course.innerText(),/신청 시작 06:00/);
  await course.click();
  await sheet.locator(".life-content").waitFor();
  assert.match(await sheet.innerText(),/2027\.01\.04 06:00 ~ 2027\.01\.05 20:00/);
  await shot("course");
  await save(/06:00 신청 시작 저장/,"20270103T210000Z");
  await save(/20:00 마감일 저장/,"20270105T110000Z");
  await page.goBack();
  await day("05").click();
  assert.match(await course.innerText(),/신청 마감 20:00/);
  await day("11").click();
  assert.equal(await course.count(),0);
  await section("장기 행사");
  const term=find(sheet,"겨울방학 수영 특강");
  assert.match(await term.innerText(),/1.11\(월\) – 2.5\(금\)/);
  await term.scrollIntoViewIfNeeded();
  await shot("long-course");
  const types=sheet.getByRole("group",{name:"장기 행사 유형"});
  const school=types.getByRole("button",{name:/^학교 /});
  await types.getByRole("button",{name:/^강좌·행사 /}).click();
  assert.equal(await term.count(),1);
  assert.equal(await find(sheet,"오산초등학교 겨울방학").count(),0);
  await school.click();
  assert.equal(await term.count(),0);
  const winter=find(sheet,"오산초등학교 겨울방학");
  assert.equal(await winter.count(),1);
  await section("다음 달");
  assert.equal(await school.getAttribute("aria-pressed"),"true");
  assert.equal(await winter.count(),1);
  assert.equal(await term.count(),0);
  assert.match(await winter.innerText(),/2026.12.31.*2.28/);
  await shot("school-periods");
  await winter.click();
  await sheet.locator(".life-content").waitFor();
  assert.equal(await sheet.locator('a[href*="nttSn=1236511"]').count(),1);
  await page.goBack();
  await winter.waitFor();
  assert.equal(await school.getAttribute("aria-pressed"),"true");
  await section("이전 달");
  await section("일정 달력");
  await day("06").click();
  const changed=find(date,"운암중 1·2학년");
  assert.match(await changed.innerText(),/등교 시각 변경/);
  await changed.click();
  await sheet.locator(".life-content").waitFor();
  assert.match(await sheet.innerText(),/3학년은 9시 50분/);
  await page.goBack();
  await day("06").waitFor();
  await section("다음 달");
  await section("다음 달");
  await sheet.locator('[data-day="2027-03-02"]').click();
  const march=find(date,"광성초 새 2학년 첫 등교");
  assert.match(await march.innerText(),/등교 09:00/);
  await march.click();
  await sheet.locator(".life-content").waitFor();
  await save(/3월 2일 일정 저장/,"20270302T000000Z");
  await shot("first-day");
  await page.goBack();
  await march.waitFor();
  await section("이전 달");
  console.log("장기 행사 분류·월 이동·방학과 개학 분리·3월 등교 일정 파일 OK");
  await sheet.locator('[data-day="2027-02-02"]').click();
  await find(date,"자치동아리 모집").click();
  await sheet.locator(".life-content").waitFor();
  assert.match(await sheet.innerText(),/2027\.02\.02/);
  assert.equal(await sheet.locator('a[href="tel:031-376-6283"]').count(),1);
  await shot("youth");
  await section("닫기");
  await sheet.waitFor({state:"hidden"});
  for(const [id,title,target] of [
    ["southern-welfare","자치동아리 모집","wr_id=242"],
    ["segyo-welfare","세교복지타운 수영장 1월 휴관일","action-value=62f400"],
    ["osan-sports-center","겨울방학 수영 특강","action-value=0cea29ae"],
    ["jukmi-gym","재개관 예정","action-value=70de32"],
  ]) {
    await page.goto(base+"/#site-"+id);
    const site=page.locator(".site-panel");
    const link=site.locator("button.today-row").filter({hasText:title});
    await link.waitFor();
    assert.equal(await link.count(),1);
    assert.equal(await site.locator('a[href*="'+target+'"]').count(),0);
    await shot(id);
    await link.click();
    await sheet.locator(".life-content").waitFor();
    assert.equal(await sheet.locator('a[href*="'+target+'"]').count(),1);
    await page.goBack();
    await link.waitFor();
    await site.locator(".sheet-close").click();
    await site.waitFor({state:"hidden"});
  }
  console.log("2월 2일 청소년 동아리 모집과 지도 시설 4곳의 일정·공식 공지 중복 제거·복귀 OK");
  assert.deepEqual(errors,[]);
  console.log("실제 /api/nearby 휴관·재개관, 신청 및 마감 시각과 캘린더 파일, 장기 수업 분리 OK");
}finally{ await browser.close(); }
