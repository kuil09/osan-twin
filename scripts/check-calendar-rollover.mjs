// node scripts/check-calendar-rollover.mjs http://localhost:3000
// Replay one public response, independent of machine timezone. No clipboard,
// residential point, timer on the server or paid data service is used.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
const base=new URL(process.argv[2]??"http://localhost:3000").origin;
const out=process.env.SHOT_DIR;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const at=stamp=>new Date("2027-"+stamp+"+09:00");
try {
  const ctx=await browser.newContext();
  const response=await ctx.request.get(base+"/api/calendar");
  assert.ok(response.ok());
  const payload=await response.json();
  await ctx.close();
  const swim=payload.local_events.find(row=>row.waitlist).id;
  const school="/school/letter-maru-h-1354460";
  const center="/class/center-2027-daewon1";
  for (const width of [320,390,1280]){
    const page=await browser.newPage({viewport:{width,height:width===320?568:844},isMobile:width<700,
      hasTouch:width<700,reducedMotion:"reduce",timezoneId:"America/Los_Angeles",serviceWorkers:"block"});
    const errors=[],requests=[];
    page.setDefaultTimeout(9000);
    page.on("pageerror",e=>errors.push(e.message));
    await page.addInitScript(()=>Object.defineProperty(navigator,"clipboard",{value:{writeText:async url=>{
      if (window.blockCopy)throw Error("Clipboard unavailable");
      window.copied=url;
    }}}));
    await page.route("**/*",r=>{
      const u=new URL(r.request().url());
      if (u.origin!==base)return r.abort();
      if (!u.pathname.startsWith("/api/") || u.pathname.startsWith("/api/data/"))return r.continue();
      requests.push(u.pathname);
      return u.pathname==="/api/calendar" ? r.fulfill({json:payload}) : r.fulfill({status:503,json:{}});
    });
    const panel=page.locator(".detail-sheet");
    const copy=panel.locator(".calendar-copy button");
    const input=panel.locator(".calendar-copy input");
    const button=name=>panel.getByRole("button",{name,exact:true});
    const visit=panel.locator(".exhibit-today");
    const tap=async el=>{await el.waitFor();await el.evaluate(node=>node.click())};
    const share=async route=>{
      await panel.locator(".life-content").waitFor();
      await page.evaluate(()=>{window.copied=null});
      await tap(copy);
      const link=base+"/#calendar/"+route;
      assert.equal(page.url(),link);
      assert.equal(await page.evaluate(()=>window.copied),link);
    };
    const snap=async tag=>{
      assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      if(out)await page.screenshot({path:out+"/"+width+"-"+tag+".png",animations:"disabled"});
    };
    let first=true;
    const before=async (stamp,route)=>{
      const deadline=at(stamp);
      if (first) {
        await page.clock.install({time:new Date(+deadline-50000)});
        first=false;
      } else {
        await page.clock.fastForward(+deadline-50000-await page.evaluate(()=>Date.now()));
        await page.clock.resume();
      }
      await page.goto(base+"/#calendar/"+route,{waitUntil:"domcontentloaded"});
      await page.waitForURL(base+"/#calendar/"+route);
      await panel.locator(".life-content").waitFor();
      await page.clock.pauseAt(new Date(+deadline-1500));
      await share(route);
    };
    const cross=()=>page.clock.fastForward(2100);
    try{
      await before("01-04T00:00:00","notices/welfare-segyo-3225");
      await cross();
      await tap(button("전체 일정 보기"));
      await share("periods/2027-01/class/welfare-segyo-3225");
      // A different reader opens the original inquiry after classes began.
      await page.clock.resume();
      await page.goto(base+"/#calendar/notices/welfare-segyo-3225");
      await panel.locator(".cal-hint").filter({hasText:"잔여 자리 문의 안내가 끝났어요"}).waitFor();
      await tap(button("전체 일정 보기"));
      await share("periods/2027-01/class/welfare-segyo-3225");
      // Share the row for Jan 5 under "next" while the grid stays on Jan 4.
      await page.goto(base+"/#calendar");
      const upcoming=panel.locator('.cal-next [data-entry="'+swim+'"][data-occurrence="2027-01-05"]');
      await tap(upcoming);
      await share("day/2027-01-05/"+swim);
      await page.goBack();
      await panel.locator('[data-day="2027-01-04"][aria-pressed=true]').waitFor();
      assert.ok(await upcoming.evaluate(node=>node===document.activeElement));
      await page.clock.pauseAt(at("01-04T00:02:00"));
      await before("01-05T20:00:00","day/2027-01-05/"+swim);
      await cross();
      await panel.getByText("본접수가 마감됐어요.").waitFor();
      assert.equal(await button("일정 링크 복사").count(),0);
      await snap("main-closed");
      await tap(button("대기 신청 일정 보기"));
      await share("day/2027-01-06/"+swim);
      await page.clock.resume();
      await page.goto(base+"/#calendar/day/2027-01-05/"+swim);
      const cutoff=panel.locator(".cal-hint").filter({hasText:"본접수가 마감됐어요"});
      await cutoff.waitFor();
      assert.match(await cutoff.innerText(),/오산스포츠센터/);
      await snap("received");
      await tap(button("대기 신청 일정 보기"));
      await share("day/2027-01-06/"+swim);
      await page.goBack();
      await panel.locator(".cal-grid").waitFor();
      await page.goForward();
      await share("day/2027-01-06/"+swim);
      await page.clock.pauseAt(at("01-05T20:02:00"));
      await page.clock.fastForward(86400000);
      await panel.getByText("대기 신청이 마감됐어요.").waitFor();
      await tap(button("전체 일정 보기"));
      await share("periods/2027-01/class/"+swim);
      const old="periods/2027-01-27"+school;
      const active="periods/2027-01-28"+school;
      await before("01-28T00:00:00",old);
      await page.evaluate(()=>{window.blockCopy=true});
      await tap(copy);
      assert.equal(await input.inputValue(),base+"/#calendar/"+old);
      await cross();
      await visit.filter({hasText:/1월 28일.*도서관 휴관/}).waitFor();
      assert.equal(await input.count(),0);
      await panel.getByText(/선택한 날짜가 지나 오늘/).waitFor();
      await page.evaluate(()=>{window.blockCopy=false});
      await share(active);
      await panel.evaluate(el=>el.scrollTop=0);
      await snap("school");
      await page.clock.resume();
      await page.reload({waitUntil:"domcontentloaded"});
      await visit.filter({hasText:/1월 28일.*도서관 휴관/}).waitFor();
      await page.goBack();
      await panel.locator('[data-entry="letter-maru-h-1354460"]').waitFor();
      assert.equal(page.url(),base+"/#calendar/periods/2027-01-28/school");
      await page.goForward();
      await share(active);
      await page.goto(base+"/#calendar/"+old);
      await panel.getByText(/선택한 날짜가 지나 오늘/).waitFor();
      await share(active);
      if (width===390) {
        // Cross the old ten-panel limit and Chrome's finite history.
        for(let i=0;i<27;i++) {
          const link=i%2 ? active : "periods/2027-02"+center;
          await page.goto(base+"/#calendar/"+link);
          await panel.locator(i%2 ? ".exhibit-today" : ".center-timetable").waitFor();
          await panel.locator(".sheet-back").waitFor();
          await share(link);
        }
        await tap(panel.locator(".sheet-back"));
        await panel.locator('[data-entry="center-2027-daewon1"]').waitFor();
        await page.goForward();
        await share("periods/2027-02"+center);
      }
      await page.clock.pauseAt(at("01-28T00:02:00"));
      await before("02-01T00:00:00","periods/2027-01"+center);
      await cross();
      await panel.getByText(/선택한 달이 지나 이번 달/).waitFor();
      await share("periods/2027-02"+center);
      await before("04-24T00:00:00","periods/2027-04-23/class/ev-001");
      await cross();
      await panel.getByText(/전체 운영 기간/).waitFor();
      await share("periods/2027-04/class/ev-001");
      await page.clock.fastForward(6*86400000);
      await panel.getByText(/일정이 끝났거나 공지가 변경/).waitFor();
      assert.equal(await copy.count(),0);
      // Closing returns to the registration map, which may request nearby
      // facilities for its default pin. Check the calendar while still open.
      assert.equal(requests.includes("/api/nearby"),false);
      await page.clock.resume();
      await tap(panel.locator(".sheet-close"));
      await panel.waitFor({state:"hidden"});
      assert.equal(page.url(),base+"/");
      assert.equal(await page.evaluate(()=>localStorage.getItem("osan-home")),null);
      assert.deepEqual(errors,[]);
      console.log(width,"자정·월말·휴관·기간 공백·종료, 문의·본접수·대기 마감, 복사 차단·복귀 OK");
    }catch(e){
      console.error(page.url(),errors,(await panel.innerText({timeout:1200}).catch(()=>"")).slice(0,450));
      if(out)await page.screenshot({path:out+"/"+width+"-failed.png"});
      throw e;
    }finally{await page.close()}
  }
}finally{await browser.close()}
