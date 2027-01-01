// node scripts/check-course-ui.mjs http://localhost:3000
// No registration, location request, third-party page, or submission.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
const base=new URL(process.argv[2] || "http://localhost:3000").origin;
const out=process.env.SHOT_DIR;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try {
  const context=await browser.newContext();
  const snapshot=await (await context.request.get(base+"/api/calendar")).json();
  await context.close();
  for(const width of [320,390,1280]){
    const page=await browser.newPage({timezoneId:"America/Los_Angeles",serviceWorkers:"block",reducedMotion:"reduce",
      hasTouch:width<800,isMobile:width<800,viewport:{width,height:width===320?568:850}});
    const errors=[],calls=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(15000);
    await page.route("**/*",route=>{
      const url=new URL(route.request().url());
      if(url.origin!==base)return route.abort();
      if(!url.pathname.startsWith("/api/")||url.pathname.startsWith("/api/data/"))return route.continue();
      calls.push(url.pathname);
      if(url.pathname==="/api/calendar")return route.fulfill({json:snapshot});
      return route.fulfill({status:503,json:{}});
    });
    const panel=page.locator(".calendar-sheet");
    const sheet=page.locator(".detail-sheet");
    const snap=async name=>{
      assert.ok(await sheet.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
      if(out)await page.screenshot({path:out+"/"+width+"-"+name+".png",animations:"disabled"});
    };
    const course=id=>sheet.locator('[data-entry="'+id+'"]');
    try{
      await page.clock.setFixedTime(new Date("2026-12-31T12:00:00+09:00"));
      await page.goto(base+"/#calendar/notices",{waitUntil:"domcontentloaded"});
      const questions=sheet.getByRole("region",{name:"신청 문의",exact:true});
      const library=course("ev-006");
      const shortcut=panel.locator(".cal-apply-link");
      await shortcut.waitFor();
      assert.equal(await library.count(),0);
      assert.equal(await course("welfare-segyo-3225").count(),0);
      await shortcut.click();
      await sheet.getByRole("heading",{name:"일자리·지원",exact:true}).waitFor();
      await sheet.locator(".jobs-entry").waitFor();
      await sheet.locator(".benefits-entry").waitFor();
      await library.waitFor();
      assert.deepEqual(await questions.locator("[data-entry]").evaluateAll(nodes=>nodes.map(n=>n.dataset.entry)),["welfare-segyo-3225","ev-006"]);
      assert.doesNotMatch(await questions.innerText(),/수강생 모집|신청 가능|접수 중/);
      await snap("inquiry");
      await library.click();
      await page.locator(".life-content").waitFor();
      assert.match(await sheet.innerText(),/잔여 자리 문의/);
      assert.equal(await sheet.locator('a[href="tel:031-8036-6492"],a[href="tel:031-8036-6195"]').count(),2);
      assert.equal(await sheet.locator(".life-content > :first-child").getAttribute("class"),"life-contact");
      await snap("contact");
      await page.goBack();
      await library.waitFor();
      assert.ok(await library.evaluate(button=>button===document.activeElement));
      await page.goBack();
      await shortcut.waitFor();
      assert.equal(page.url(),base+"/#calendar/notices");
      assert.ok(await shortcut.evaluate(button=>button===document.activeElement));
      await page.clock.setFixedTime(new Date("2027-01-20T09:00:00+09:00"));
      await page.goto(base+"/#calendar/periods",{waitUntil:"domcontentloaded"});
      await library.waitFor();
      assert.equal(await library.count(),1);
      await library.scrollIntoViewIfNeeded();
      assert.match(await library.innerText(),/수업 기간/);
      assert.doesNotMatch(await library.innerText(),/수강생 모집/);
      await snap("class");
      await library.click();
      await page.locator(".life-content").waitFor();
      assert.doesNotMatch(await sheet.innerText(),/수강생 모집|선착순|신청 안내|잔여 자리 문의/);
      assert.match(await sheet.innerText(),/수업 2027.01.12/);
      await snap("started");
      await page.goBack();
      await library.waitFor();
      await panel.getByRole("button",{name:"공지·소식",exact:true}).click();
      await panel.locator(".cal-notices").waitFor();
      await shortcut.click();
      await sheet.getByRole("region",{name:"접수 중",exact:true}).waitFor();
      assert.equal(await questions.count(),0);
      assert.equal(await library.count(),0);
      assert.ok(!calls.includes("/api/nearby"));
      assert.deepEqual(errors,[]);
      console.log(width,"선착순 문의·연락처, 수업과 접수 구분, 개강 후 중복 제거 OK");
    }catch(error){
      if(out)await page.screenshot({path:out+"/"+width+"-failed.png"});
      throw error;
    }finally{await page.close()}
  }
}finally{await browser.close()}
