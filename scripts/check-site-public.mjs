// node scripts/check-site-public.mjs http://localhost:3000
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
const base=new URL(process.argv[2]??"http://localhost:3000").origin;
const out=process.env.SHOT_DIR;
if (out) await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try {
  for (const width of [320,390,1280]) {
    const page=await browser.newPage({viewport:{width,height:width===320?568:820},hasTouch:width<600,isMobile:width<600,
      timezoneId:"Asia/Seoul",serviceWorkers:"block",reducedMotion:"reduce"});
    const errors=[],calls=[];
    const screenshot=async label=>{if (out) await page.screenshot({path:out+"/"+width+"-"+label+".png",animations:"disabled"})};
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(13000);
    await page.clock.setFixedTime(new Date("2026-12-31T16:00:00+09:00"));
    await page.route("**/*",r=>{
      const u=new URL(r.request().url());
      if (u.origin!==base) return r.abort();
      if (!u.pathname.startsWith("/api/") || u.pathname.startsWith("/api/data/")) return r.continue();
      calls.push(u.pathname+u.search);
      if (u.pathname==="/api/calendar") {
        if (width===320 && calls.filter(path=>path==="/api/calendar").length===1) return r.fulfill({status:503,json:{}});
        return r.continue();
      }
      return r.fulfill({status:503,json:{}});
    });
    try {
      const panel=page.locator(".site-panel");
      const detail=page.locator(".detail-sheet");
      // Jumping to another facility only changes the fragment. All five
      // panels share the first calendar result (and at most one retry).
      const cases=[
        ["osan-sports-center","겨울방학 수영 특강","action-value=0cea29ae"],
        ["segyo-welfare","세교복지타운 수영장 1월 휴관일","action-value=62f400"],
        ["southern-welfare","자치동아리 모집","wr_id=242"],
        ["osan-art-museum","인상주의 시대의 거장","idx=5926"],
        ["jukmi-gym","재개관 예정","action-value=70de32"],
      ];
      for (const [id,title,post] of cases) {
        const link=base+"/#site-"+id;
        await page.goto(link,{waitUntil:"domcontentloaded"});
        await panel.waitFor();
        const row=panel.locator("button.today-row").filter({hasText:title});
        if (width===320 && id==="osan-sports-center") {
          await panel.locator(".nearby-retry").waitFor();
          assert.ok(await panel.locator("a[href^='tel:']").count()>0);
          assert.ok(await panel.locator("a[href^='https://']").count()>0);
          await screenshot("offline");
          await panel.locator(".nearby-retry").click();
        }
        await row.waitFor();
        assert.equal(await row.count(),1);
        assert.equal(await panel.locator('a[href*="'+post+'"]').count(),0);
        assert.ok(await panel.evaluate(p=>p.scrollWidth<=p.clientWidth+1));
        if(id==="osan-art-museum"){
          assert.equal(await panel.locator("button.venue-article").filter({hasText:"야외컨테이너전"}).count(),1);
        }
        await row.scrollIntoViewIfNeeded();
        await screenshot(id);
        await row.click();
        await detail.locator(".life-content").waitFor();
        assert.equal(await detail.locator('a[href*="'+post+'"]').count(),1);
        assert.doesNotMatch(await detail.innerText(),/집에서 직선/);
        if(id==="osan-art-museum"){
          assert.ok(await detail.locator('a[href="tel:031-379-9940"]').isVisible());
          assert.match(await detail.innerText(),/오늘 18:00까지 관람/);
          assert.equal(await detail.getByRole("link",{name:/전시 안내/}).count(),1);
          assert.doesNotMatch(await detail.innerText(),/예매|신청|게시|22:00/);
          await screenshot("exhibit");
        }
        if (id==="osan-sports-center") await detail.locator(".sheet-back").click();
        else await page.goBack();
        await row.waitFor();
        assert.equal(page.url(),link);
      }
      assert.equal(calls.some(path=>path.startsWith("/api/nearby")),false);
      assert.equal(calls.filter(path=>path.startsWith("/api/calendar")).length,width===320?2:1);
      assert.equal(await page.evaluate(()=>localStorage.getItem("osan-home")),null);
      await panel.locator(".sheet-close").click();
      await panel.waitFor({state:"hidden"});
      assert.equal(page.url(),base+"/");
      assert.deepEqual(errors,[]);
      console.log(width,"집 미등록 · 시설 5곳 일정/공지, 링크 중복, 좌표 미전송, 뒤로가기와 닫기 OK");
    } catch(error) {
      console.error(page.url(),calls,(await page.locator("body").innerText()).slice(0,470));
      await screenshot("error");
      throw error;
    } finally {await page.close()}
  }
} finally {await browser.close()}
