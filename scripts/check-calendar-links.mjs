// node scripts/check-calendar-links.mjs http://localhost:3000
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
const base=new URL(process.argv[2]??"http://localhost:3000").origin;
const out=process.env.SHOT_DIR;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try{
  const ctx=await browser.newContext();
  const response=await ctx.request.get(base+"/api/calendar");
  assert.ok(response.ok());
  const payload=await response.json();
  await ctx.close();
  for(const width of [320,390,1280]){
    const page=await browser.newPage({viewport:{width,height:width===320?568:844},hasTouch:width<700,isMobile:width<700,
      reducedMotion:"reduce",serviceWorkers:"block",timezoneId:"America/Los_Angeles"});
    const shot=async tag=>{if(out)await page.screenshot({path:out+"/"+width+"-"+tag+".png",animations:"disabled"})};
    const errors=[],requests=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(10000);
    try{
      await page.clock.setFixedTime(new Date("2026-12-31T19:15:00+09:00"));
      // No access to the computer clipboard.
      await page.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{
        value:{writeText:async text=>{window.copied=text}}
      }));
      await page.route("**/*",r=>{
        const u=new URL(r.request().url());
        if(u.origin!==base)return r.abort();
        if(!u.pathname.startsWith("/api/") || u.pathname.startsWith("/api/data/"))return r.continue();
        requests.push(u.pathname);
        if(u.pathname==="/api/calendar")return r.fulfill({json:payload});
        return r.fulfill({status:503,json:{}});
      });
      const panel=page.locator(".detail-sheet");
      const click=name=>panel.getByRole("button",{name,exact:true}).first().click();
      const entry=id=>panel.locator('[data-entry="'+id+'"]');
      const office=entry("center-2027-daewon2");
      const list=base+"/#calendar/periods/2027-01/class";
      const deep=list+"/center-2027-daewon2";
      const detail=panel.locator(".center-timetable");
      const fit=async()=>assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      await page.goto(base+"/#calendar/periods",{waitUntil:"domcontentloaded"});
      await panel.locator(".cal-jump").waitFor();
      await shot("first");
      await panel.locator(".cal-jump").click();
      await office.waitFor();
      assert.equal(page.url(),list);
      await fit();
      await shot("centers");
      await office.click();
      await detail.waitFor();
      assert.equal(page.url(),deep);
      await click("일정 링크 복사");
      await panel.getByText("링크를 복사했어요").waitFor();
      assert.equal(await page.evaluate(()=>window.copied),deep);
      await page.reload({waitUntil:"domcontentloaded"});
      await detail.waitFor();
      assert.equal(page.url(),deep);
      assert.doesNotMatch(page.url(),/lat|lon|세대|행복|우리집/);
      assert.match(await detail.innerText(),/복된우리교회.*\n동부대로 332-13 · 더테라스퀘어 나동/);
      assert.match(await detail.innerText(),/벧엘교회.*\n청호로 63/);
      for(const [name,coords] of [["복된우리교회","37.1320802376513,127.079081693241"],["벧엘교회","37.1315778,127.0839331"]]){
        const link=detail.getByRole("link",{name:new RegExp(name+" 길찾기")});
        assert.equal(decodeURIComponent(await link.getAttribute("href")),"https://map.kakao.com/link/to/"+name+","+coords);
      }
      await fit();
      await shot("restored");
      await page.goBack();
      await office.waitFor();
      assert.equal(page.url(),list);
      await page.waitForFunction(()=>document.activeElement?.dataset.entry==="center-2027-daewon2");
      await page.goForward();
      await detail.waitFor();
      await panel.locator(".sheet-back").click();
      await office.waitFor();
      await panel.getByRole("button",{name:/^학교 \d/}).click();
      await click("다음 달");
      assert.equal(page.url(),base+"/#calendar/periods/2027-02/school");
      await click("다음 달");
      await panel.getByText(/학교 일정이 없어/).waitFor();
      assert.equal(await panel.getByRole("button",{name:/^전체 /}).getAttribute("aria-pressed"),"true");
      assert.ok(await panel.locator("[data-entry]").count()>0);
      await shot("fallback");
      await click("이전 달");
      assert.equal(await panel.getByRole("button",{name:/^학교 /}).getAttribute("aria-pressed"),"true");
      const day=base+"/#calendar/day/2027-01-05/family-idream-453";
      await page.goto(day);
      await panel.locator(".date-lines").filter({hasText:"종일제"}).waitFor();
      assert.equal(page.url(),day);
      await shot("special");
      await page.goBack();
      await panel.locator('[data-day="2027-01-05"][aria-pressed=true]').waitFor();
      await click("장기 행사");
      await panel.locator(".period-scope button[aria-pressed=true]").filter({hasText:"1월 5일 포함"}).waitFor();
      assert.equal(page.url(),base+"/#calendar/periods/2027-01-05");
      const jan4=base+"/#calendar/periods/2027-01-04/class";
      await page.goto(jan4);
      await entry("art-5926").waitFor();
      assert.equal(await panel.locator(".sheet-back").count(),0);
      assert.match(await entry("art-5926").innerText(),/1월 4일 휴관/);
      assert.doesNotMatch(await entry("art-5443").innerText(),/휴관/);
      assert.equal(await entry("ev-007").count(),0);
      await fit();
      await shot("visit");
      await entry("art-5926").click();
      await panel.locator(".exhibit-today").filter({hasText:"1월 4일 휴관"}).waitFor();
      assert.equal(page.url(),jan4+"/art-5926");
      await page.reload();
      await panel.locator(".exhibit-today").filter({hasText:"1월 4일 휴관"}).waitFor();
      await page.goBack();
      await entry("art-5926").waitFor();
      assert.equal(await panel.locator(".sheet-back").count(),0);
      assert.equal(page.url(),jan4);
      await panel.locator(".period-scope button").last().click();
      await entry("ev-007").waitFor();
      await click("공지·소식");
      const club=entry("youth-onycc-242");
      await club.waitFor();
      assert.match(await club.innerText(),/접수 기간.*2\.2/);
      await shot("applications");
      await club.click();
      await panel.locator(".life-content").waitFor();
      assert.equal(page.url(),base+"/#calendar/notices/youth-onycc-242");
      await page.goBack();
      await club.waitFor();
      assert.ok(await club.evaluate(b=>b===document.activeElement));
      await page.goto(base+"/#calendar/periods/2027-01/class/expired-event");
      await panel.getByText(/끝났거나 변경/).waitFor();
      assert.equal(page.url(),list);
      assert.equal(await panel.locator(".calendar-copy").count(),0);
      await page.goto(base+"/#calendar/periods/2099-12");
      await panel.getByText(/아직 그달의 일정이 없어/).waitFor();
      assert.equal(page.url(),base+"/#calendar/periods");
      assert.equal(requests.includes("/api/nearby"),false);
      assert.equal(await page.evaluate(()=>localStorage.getItem("osan-home")),null);
      assert.deepEqual(errors,[]);
      console.log(width,"다음 달 개강, 공개 링크 복사, 복귀·전진, 빈 분류, 종료 링크, 집 좌표 미전송 OK");
    }catch(error){
      console.log(page.url(),requests,errors,(await page.locator("body").innerText()).slice(0,455));
      await shot("error");throw error;
    }finally{await page.close()}
  }
}finally{await browser.close()}
