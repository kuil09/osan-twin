// node scripts/check-detail-journey.mjs http://localhost:3353
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";

const base=process.argv[2]??"http://localhost:3000";
const out=process.env.SHOT_DIR;
if (out) await mkdir(out,{recursive:true});
const home={name:"우리집",address:"경기도 오산시",lat:37.159429,lon:127.076737,dong:"중앙동"};
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const page=await browser.newPage({timezoneId:"Asia/Seoul",viewport:{width:390,height:844},reducedMotion:"reduce"});
page.setDefaultTimeout(14000);
const errors=[];
page.on("pageerror",e=>errors.push(e.message));
const shot=async id=>{if(out) await page.screenshot({path:out+"/"+id+".png",animations:"disabled"})};
const sheet=page.locator(".detail-sheet");
const close=async()=>{await sheet.locator(".sheet-close").click();await sheet.waitFor({state:"hidden"})};
const section=label=>page.getByRole("button",{name:label,exact:true}).first().click();
const select=name=>sheet.locator("button.today-row").filter({hasText:name}).first().click();
const save=async(re,date)=>{
  const pending=page.waitForEvent("download");
  await sheet.getByRole("button",{name:re}).click();
  const file=await pending;
  const ics=await readFile(await file.path(),"utf8");
  assert.ok(ics.includes((date.includes("T") ? "DTSTART:" : "DTSTART;VALUE=DATE:")+date));
  const uid=ics.match(/UID:([^\r\n]+)/)[1];
  await file.delete();
  return uid;
};
try {
  await page.addInitScript(v=>localStorage.setItem("osan-home",JSON.stringify(v)),home);
  await page.clock.setFixedTime(new Date("2026-12-31T11:00:00+09:00"));
  await page.goto(base,{waitUntil:"domcontentloaded"});
  await section("일정·공지");
  await section("장기 행사");
  await section("다음 달");
  await sheet.locator(".cal-row").filter({hasText:"운암초 겨울방학 돌봄교실"}).click();
  const school=sheet.locator(".life-content");
  await school.locator('a[href="tel:031-376-1595"]').waitFor();
  assert.equal(await school.locator('a[href^="https://unam-e.goehs.kr/"][href*="nttSn=1353113"]').count(),1);
  assert.equal(await school.getByRole("link",{name:/학사일정/}).count(),1);
  await shot("school");
  await close();
  await section("일자리·지원");
  for(const name of ["접수 중","접수 예정","신청 문의"]){
    await sheet.getByRole("region",{name,exact:true}).waitFor();
  }
  const ids=await sheet.locator("button.today-row[data-entry]").evaluateAll(nodes=>nodes.map(n=>n.dataset.entry));
  assert.equal(new Set(ids).size,ids.length);
  assert.doesNotMatch(await sheet.innerText(),/면접 준비 비용|오색전 인센티브/);
  assert.match(await sheet.innerText(),/신청 예정 2027.01.20 ~ 2027.01.26 18:00/);
  assert.doesNotMatch(await sheet.innerText(),/중앙동 문화강좌/);
  const sounds=sheet.getByRole("region",{name:"접수 예정",exact:true}).locator("button.today-row").filter({hasText:"소리울도서관 겨울"});
  assert.match(await sounds.innerText(),/신청 시작 2027.01.04 10:00\s+수업 2027.01.19/);
  await sounds.click();
  const file=page.waitForEvent("download");
  await sheet.getByRole("button",{name:/10:00 신청 시작 저장/}).click();
  const opening=await file;
  assert.match(await readFile(await opening.path(),"utf8"),/DTSTART:20270104T010000Z/);
  await opening.delete();
  await shot("opening");
  await close();
  await section("일자리·지원");
  await select("출산·입양 장려금");
  assert.match(await sheet.locator(".support-payments").innerText(),/넷째 이상[\s\S]*600만 원[\s\S]*200만 원씩 3년/);
  await sheet.getByRole("link",{name:/지원 사업 안내/}).waitFor();
  await shot("support");
  await close();
  await section("생활편의");
  for(const name of ["집 근처","날씨·안전","생활 안내·예약","동네 소식"]){
    await sheet.getByRole("heading",{name,exact:true}).first().waitFor();
  }
  const shops=sheet.getByRole("region",{name:"동네 가게 개폐업·인허가"});
  const summary=shops.locator("summary");
  await summary.waitFor();
  assert.equal(await shops.locator("button.today-row").first().isVisible(),false);
  await summary.click();
  await shops.locator("button.today-row").first().waitFor();
  const business=await shops.locator("button.today-row").first().getAttribute("data-entry");
  assert.ok(business);
  await section("공사·개발");
  await sheet.getByRole("heading",{name:"개발 계획·사업 공고"}).waitFor();
  assert.equal(await shops.count(),0);
  assert.equal(await sheet.locator('[data-entry="'+business+'"]').count(),0);
  await select("운암뜰");
  await sheet.locator("a[href^='https://']").first().waitFor();
  assert.equal(await sheet.getByRole("link",{name:/시의회 회의록/}).count(),1);
  assert.equal(await sheet.getByRole("link",{name:/경기도 고시/}).count(),1);
  await shot("change");
  await close();
  await page.clock.setFixedTime(new Date("2027-01-28T20:15:00+09:00"));
  await section("일정·공지");
  await sheet.locator('[data-day="2027-01-30"]').click();
  await sheet.locator(".cal-selected .cal-row").filter({hasText:"김장훈"}).click();
  await shot("event");
  const a=await save(/예매 마감 저장/,"20270129");
  const b=await save(/17:00 공연 일정 저장/,"20270130T080000Z");
  assert.notEqual(a,b);
  await close();
  assert.deepEqual(errors,[]);
  console.log("School contact, support and change links, calendar date and UID separation OK");
} catch(e) { await shot("failed");console.log((await page.locator("body").innerText()).slice(-900),errors); throw e; }
finally { await browser.close(); }
