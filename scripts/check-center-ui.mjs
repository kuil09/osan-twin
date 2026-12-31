// node scripts/check-center-ui.mjs http://localhost:3000
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
const base=new URL(process.argv[2]||"http://localhost:3000").origin;
const out=process.env.SHOT_DIR;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const cases=[
  ["ev-001","중앙동",6,12],
  ["center-2027-daewon1","대원1동",12,25],
  ["center-2027-daewon2","대원2동",4,8],
  ["center-2027-namchon","남촌동",8,17],
  ["center-2027-chopyeong","초평동",9,18],
  ["center-2027-sema","세마동",6,18],
  ["center-2027-sinjang1","신장1동",3,5],
];
try {
  const ctx=await browser.newContext();
  const payload=await (await ctx.request.get(base+"/api/calendar")).json();
  await ctx.close();
  for(const width of [320,390,1280]) {
    const page=await browser.newPage({timezoneId:"America/Los_Angeles",serviceWorkers:"block",
      reducedMotion:"reduce",viewport:{width,height:width===320?568:850},isMobile:width<800,hasTouch:width<800});
    const errors=[],requests=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(9000);
    const snap=async tag=>{if(out)await page.screenshot({path:out+"/"+width+"-"+tag+".png"})};
    try {
      await page.clock.setFixedTime(new Date("2026-12-31T23:10:00+09:00"));
      await page.route("**/*",r=>{
        const u=new URL(r.request().url());
        if(u.origin!==base)return r.abort();
        if(u.pathname.startsWith("/api/data/") || !u.pathname.startsWith("/api/"))return r.continue();
        requests.push(u.pathname);
        if(u.pathname==="/api/calendar")return r.fulfill({json:payload});
        return r.fulfill({status:503,json:{}});
      });
      const table=page.locator(".center-timetable");
      const rows=table.locator("li");
      const button=name=>table.getByRole("button",{name,exact:true});
      const fit=async()=>assert.ok(await table.evaluate(el=>el.clientWidth>0 && el.scrollWidth<=el.clientWidth+1 &&
        el.closest(".detail-sheet").scrollWidth<=el.closest(".detail-sheet").clientWidth+1));
      for (const [day,label] of [["04","1월 4일(월) 기준"],["31","1월 31일(일) 기준"]]) {
        const list=base+"/#calendar/periods/2027-01-"+day+"/class";
        await page.goto(list,{waitUntil:"domcontentloaded"});
        for(const [id,dong,count,all] of cases) {
          const entry=page.locator('[data-entry="'+id+'"]');
          await entry.waitFor();
          assert.equal(await page.locator(".calendar-sheet .sheet-back").count(),0);
          const roster=page.locator(".cal-term-day");
          if(day==="04") {
            assert.match(await roster.innerText(),/월요일 시간표 · 48개 반/);
            assert.match(await roster.innerText(),/대표 강좌만 수록/);
            assert.ok((await entry.innerText()).includes(count ? count+"개 반" : "해당 반 없음"));
          }else{
            assert.match(await roster.innerText(),/일요일 수업이 없어요/);
            assert.doesNotMatch(await entry.innerText(),/개 반/);
          }
          if(dong==="중앙동"){
            await roster.evaluate(el=>el.parentElement.scrollIntoView({block:"center"}));
            await snap(day+"-roster");
            if(day==="04"){
              const info=page.locator(".cal-preparing");
              assert.equal(await info.count(),1);
              await info.locator("summary").click();
              await info.getByRole("link",{name:"신장2동 공지 ↗"}).waitFor();
              assert.equal(await info.locator('a[href="tel:031-8036-8036"]').count(),1);
              assert.equal(await info.locator("[data-entry]").count(),0);
              await info.evaluate(el=>el.scrollIntoView({block:"center"}));
              await snap("preparing");
              await info.locator("summary").click();
            }
          }
          await entry.click();
          await table.waitFor();
          assert.equal(page.url(),list+"/"+id);
          if(dong==="대원1동"){
            await page.reload({waitUntil:"domcontentloaded"});
            await table.waitFor();
          }
          assert.equal(await button(label).getAttribute("aria-pressed"),"true");
          assert.equal(await rows.count(),day==="04"?count:0);
          await table.getByRole("link",{name:dong+" 행정복지센터 길찾기",exact:true}).waitFor();
          if(day==="31")assert.match(await table.innerText(),/일요일 수업이 없어요/);
          if(day==="04"&&dong==="신장1동")assert.match(await table.innerText(),/라인댄스/);
          await fit();
          if(["대원1동","신장1동","남촌동"].includes(dong)) {
            await button(label).evaluate(el=>el.scrollIntoView({block:"center"}));
            await snap(day+"-"+id);
          }
          await button("전체").click();
          assert.equal(await rows.count(),all);
          if(dong==="대원2동")assert.equal(await table.getByRole("link",{name:/교회 길찾기/}).count(),2);
          await fit();
          await button(label).click();
          assert.equal(await rows.count(),day==="04"?count:0);
          await page.goBack();
          await entry.waitFor();
          assert.equal(page.url(),list);
          await page.waitForFunction(id=>document.activeElement?.dataset.entry===id,id);
        }
      }
      for (const day of ["27","29"]) {
        const path=base+"/#calendar/periods/2027-04-"+day+"/class";
        await page.goto(base+"/#calendar/periods/2027-04/class",{waitUntil:"domcontentloaded"});
        const extra=page.getByRole("button",{name:new RegExp("중앙동 경기민요 · 4월 "+day+"일")});
        await extra.waitFor();
        if(day==="27") {
          await extra.evaluate(el=>el.scrollIntoView({block:"center"}));
          await snap("april");
        }
        await extra.click();
        await page.waitForURL(path);
        const jung=page.locator('[data-entry="ev-001"]');
        await jung.waitFor();
        assert.match(await jung.innerText(),new RegExp("경기민요 4."+day));
        await jung.click();
        await table.waitFor();
        assert.equal(await rows.count(),1);
        assert.match(await rows.innerText(),/경기민요/);
        assert.match(await page.locator(".date-lines").innerText(),/경기민요 2027\.04\.27 · 2027\.04\.29/);
        assert.doesNotMatch(await rows.innerText(),/4월 27일과 29일/);
        assert.match(await rows.locator("a").getAttribute("href"),/LFT0030041/);
        await fit();
        await snap("extra-"+day);
        const plan=rows.locator(".course-dates");
        assert.match(await plan.locator("summary").innerText(),day==="27" ? /32회차/ : /33회차/);
        await plan.locator("summary").click();
        assert.equal(await plan.locator("time").count(),33);
        assert.equal(await plan.locator('time[aria-current="date"]').getAttribute("datetime"),"2027-04-"+day);
        await plan.evaluate(el=>el.scrollIntoView({block:"center"}));
        await fit();
        await snap("plan-"+day);
        await page.goBack();
        await jung.waitFor();
      }
      assert.ok(!requests.includes("/api/nearby"));
      assert.deepEqual(errors,[]);
      console.log(width,"7개 동 월요일·일요일 14개 경로, 103개 반 전체·요일, 주관 센터·외부 교실, 복귀 확인");
    } catch(e) {
      await snap("failed");
      throw e;
    } finally {await page.close()}
  }
}finally{await browser.close()}
