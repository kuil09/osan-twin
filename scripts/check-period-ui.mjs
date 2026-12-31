// node scripts/check-period-ui.mjs http://localhost:3000
// Reuse one public snapshot. No home coordinate or primary source request.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
const base=new URL(process.argv[2] || "http://localhost:3000").origin;
const out=process.env.SHOT_DIR;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try {
  const context=await browser.newContext();
  const payload=await (await context.request.get(base+"/api/calendar")).json();
  await context.close();
  for(const width of [320,390,1280]){
    const page=await browser.newPage({timezoneId:"America/Los_Angeles",serviceWorkers:"block",reducedMotion:"reduce",
      hasTouch:width<800,isMobile:width<800,viewport:{width,height:width===320?568:850}});

    page.setDefaultTimeout(12000);
    const errors=[],calls=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",async r=>{
      const u=new URL(r.request().url());
      if(u.origin!==base)return r.abort();
      if(!u.pathname.startsWith("/api/") || u.pathname.startsWith("/api/data/"))return r.continue();
      calls.push(u.pathname);
      if(u.pathname==="/api/calendar")return r.fulfill({json:payload});
      return r.fulfill({status:503,json:{}});
    });
    try{
      await page.clock.install({time:new Date("2027-02-05T23:59:10+09:00")});
      await page.goto(base+"/#calendar/periods",{waitUntil:"domcontentloaded"});
      const panel=page.locator(".calendar-sheet");
      const back=page.locator(".detail-sheet .sheet-back");
      const periods=panel.getByRole("button",{name:"장기 행사",exact:true});
      const club=panel.locator('[data-entry="welfare-osan-6435"]');
      const unam=panel.locator('[data-entry="letter-unam-e-1352493"]');
      const sedam=panel.locator('[data-entry="school-sedam-e-1336933"]');
      const snap=async (item,name)=>{
        await item.scrollIntoViewIfNeeded();
        assert.ok(await item.evaluate(n=>[n,...n.querySelectorAll("span,strong,small")].every(el=>el.scrollWidth<=el.clientWidth+2||!el.clientWidth)));
        if(out)await page.screenshot({path:out+"/"+width+"-"+name+".png",animations:"disabled"});
      };
      await periods.waitFor();
      await club.waitFor();
      // Let the app hydrate with a ticking clock. Freezing during hydration can
      // suspend React's reveal of an already received calendar response.
      await page.clock.pauseAt(new Date("2027-02-05T23:59:58+09:00"));
      assert.equal(await periods.getAttribute("aria-pressed"),"true");
      assert.equal(await club.count(),1);
      assert.doesNotMatch(await club.innerText(),/어린이식당 종료/);
      await club.click();
      await page.locator(".life-content").waitFor();
      await page.clock.fastForward(3000);
      const lines=page.locator(".date-lines").first();
      assert.match(await lines.innerText(),/어린이식당 종료.*2027\.02\.05/);
      assert.doesNotMatch(await lines.innerText(),/배움놀이터 종료/);
      await back.click();
      await club.waitFor();
      assert.match(await club.innerText(),/어린이식당 종료.*2\.5/);
      await snap(club,"child");
      const count=()=>calls.filter(x=>x==="/api/calendar").length;
      assert.equal(count(),1);
      const jump=async days=>{
        const before=count();
        const updated=page.waitForResponse(r=>r.url()===base+"/api/calendar" && r.ok());
        await page.clock.fastForward(days*86400000);
        await (await updated).finished();
        assert.equal(count(),before+1);
      };
      await jump(13);
      for (const [row,text] of [[unam,/이용 제한.*2\.19.*2\.26/],[sedam,/휴관.*2\.18.*2\.26/]]) {
        assert.equal(await row.count(),1);
        assert.match(await row.innerText(),/평일 이용 종료/);
        assert.match(await row.innerText(),text);
        const states=await row.locator(".period-dates .cal-line").evaluateAll(lines=>
          lines.map(el=>[el.dataset.tone,getComputedStyle(el).color]));
        assert.deepEqual(states.map(line=>line[0]),["restricted","ended"]);
        assert.notEqual(states[0][1],states[1][1]);
        await snap(row,"library");
      }
      await unam.click();
      await page.locator(".life-content").waitFor();
      await jump(8);
      await page.goBack();
      await periods.waitFor();
      assert.ok(await periods.evaluate(n=>n===document.activeElement));
      for(const row of [club,unam,sedam])assert.equal(await row.count(),0);
      assert.equal(count(),3);
      assert.ok(!calls.includes("/api/nearby"));
      assert.deepEqual(errors,[]);
      console.log(width,"장기 일정별 종료, 휴관 중 노출, 만료 후 탭으로 초점 복귀 OK");
    }catch(e){
      if(out)await page.screenshot({path:out+"/"+width+"-failed.png"});
      throw e;
    }finally{await page.close()}
  }
}finally{await browser.close()}
