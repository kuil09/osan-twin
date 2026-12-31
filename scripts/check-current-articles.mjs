// node scripts/check-current-articles.mjs http://localhost:3419
// Exercise existing home and calendar polls with local responses only.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";

const base=new URL(process.argv[2] ?? "http://localhost:3000");
assert.ok(["localhost","127.0.0.1"].includes(base.hostname));
const event=JSON.parse(readFileSync(new URL("../data/local_events.json",import.meta.url),"utf8"))
  .items.find(item=>item.id==="ev-009");
const original={...event,kind:"event",positions:[],address:"",phone:""};
const corrected={...original,title:"공연 회차 변경 안내",summary:"토요일 첫 공연은 오후 두 시입니다.",sessions:original.sessions.slice(1)};
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try {
  for(const home of [false,true]){
    const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:"Asia/Seoul",
      hasTouch:true,isMobile:true,reducedMotion:"reduce",serviceWorkers:"block"});
    page.setDefaultTimeout(15000);
    const errors=[];
    page.on("pageerror",error=>errors.push(error.message));
    await page.clock.install({time:new Date("2027-01-16T09:00:00+09:00")});
    if(home)await page.addInitScript(()=>localStorage.setItem("osan-home",JSON.stringify({
      name:"우리집",lat:37.159429,lon:127.076737,dong:"중앙동",address:"경기도 오산시",
    })));
    const endpoint=home?"/api/nearby":"/api/calendar";
    let data=[original];
    await page.route("**/*",r=>{
      const u=new URL(r.request().url());
      if(u.origin!==base.origin)return r.abort();
      if(!u.pathname.startsWith("/api/") || u.pathname.startsWith("/api/data/"))return r.continue();
      if(u.pathname!==endpoint || !data)return r.fulfill({status:503,json:{}});
      return r.fulfill({json:{today:"2027-01-16",places:[],open_places:[],life_places:[],
        events:[],local_events:data,changes:[],life:null,checked_at:"2026-12-31T10:00:00+09:00"}});
    });
    const refresh=async rows=>{
      data=rows;
      const response=page.waitForResponse(r=>new URL(r.url()).pathname===endpoint);
      await page.clock.fastForward(61000);
      assert.equal((await response).status(),rows?200:503);
    };
    const sheet=page.locator(".detail-sheet");
    const row=home?sheet.locator(".venue-article"):sheet.locator('.cal-selected [data-entry="ev-009"]');
    try {
      await page.goto(base.origin+(home?"/":"/#calendar"),{waitUntil:"domcontentloaded"});
      if(home)await page.locator(".news-count").filter({hasText:"오산문화예술회관"}).first().locator(".news-badge").click();
      await row.click();
      await sheet.locator(".life-content").waitFor();
      const count=home?5:3;
      assert.equal(await sheet.locator(".session-save").count(),count);
      await refresh(null);
      if(home)await sheet.locator(".nearby-outage").waitFor();
      assert.equal(await sheet.locator(".session-save").count(),count);
      await refresh([corrected]);
      await sheet.locator(".article-title").filter({hasText:corrected.title}).waitFor();
      assert.equal(await sheet.locator(".session-save").count(),count-1);
      if(!home)assert.doesNotMatch(await sheet.innerText(),/1월 17일/);
      await page.goBack();
      await row.filter({hasText:corrected.title}).waitFor();
      await page.goForward();
      await sheet.locator(".article-title").filter({hasText:corrected.title}).waitFor();
      await refresh([]);
      await sheet.getByRole("status").filter({hasText:/일정이 끝났거나/}).waitFor();
      assert.equal(await sheet.locator(".session-save").count(),0);
      await page.goBack();
      if(home)await sheet.getByText("이곳에 현재 표시할 소식이 없어요.").waitFor();
      else await sheet.locator(".cal-selected .cal-empty").waitFor();
      assert.equal(await row.count(),0);
      assert.deepEqual(errors,[]);
      console.log(endpoint,"장애·정정·복귀·삭제와 선택 회차 확인");
    } finally {await page.close();}
  }
} finally {await browser.close();}
