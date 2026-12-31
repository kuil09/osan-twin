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
  assert.ok(ics.includes("DTSTART;VALUE=DATE:"+date));
  const uid=ics.match(/UID:([^\r\n]+)/)[1];
  await file.delete();
  return uid;
};
try {
  await page.addInitScript(v=>localStorage.setItem("osan-home",JSON.stringify(v)),home);
  await page.clock.setFixedTime(new Date("2026-12-31T11:00:00+09:00"));
  await page.goto(base,{waitUntil:"domcontentloaded"});
  await section("행사·공지");
  await select("운암초등학교");
  await sheet.locator(".life-content a[href^='tel:']").first().waitFor();
  assert.ok(await sheet.locator("a[href^='https://']").count()>=1);
  await shot("school");
  await close();
  await section("모집·지원");
  assert.doesNotMatch(await sheet.innerText(),/면접 준비 비용|오색전 인센티브/);
  assert.match(await sheet.innerText(),/신청 예정 2027.01.20 ~ 2027.01.26 18:00/);
  await select("출산·입양 장려금");
  assert.match(await sheet.locator(".support-payments").innerText(),/넷째 이상[\s\S]*600만 원[\s\S]*200만 원씩 3년/);
  await sheet.getByRole("link",{name:/지원 사업 안내/}).waitFor();
  await shot("support");
  await close();
  await section("동네 변화");
  await select("운암뜰");
  await sheet.locator("a[href^='https://']").first().waitFor();
  assert.equal(await sheet.getByRole("link",{name:/시의회 회의록/}).count(),1);
  assert.equal(await sheet.getByRole("link",{name:/경기도 고시/}).count(),1);
  await shot("change");
  await close();
  await page.clock.setFixedTime(new Date("2027-01-28T20:15:00+09:00"));
  await section("행사·공지");
  await select("김장훈");
  await shot("event");
  const a=await save(/예매 마감 저장/,"20270129");
  const b=await save(/공연 일정 저장/,"20270130");
  assert.notEqual(a,b);
  await close();
  assert.deepEqual(errors,[]);
  console.log("School contact, support and change links, calendar date and UID separation OK");
} catch(e) { await shot("failed");console.log((await page.locator("body").innerText()).slice(-900),errors); throw e; }
finally { await browser.close(); }
