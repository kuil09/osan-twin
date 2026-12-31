// node scripts/check-art-periods.mjs http://localhost:3000
// Start with live calendar entries, then advance the local clock without
// transmitting fixture addresses or multiplying requests.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const base=new URL(process.argv[2]??"http://localhost:3000").origin;
const out=process.env.SHOT_DIR;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try{
  const ctx=await browser.newContext();
  const response=await ctx.request.get(base+"/api/calendar");
  const calendar=await response.json();
  await ctx.close();
  const venue=calendar.local_events.find(x=>x.id==="art-5926");
  assert.ok(venue);
  for(const width of [320,390,1280]){
    const page=await browser.newPage({viewport:{width,height:width===320?568:840},
      hasTouch:width<600,isMobile:width<600,timezoneId:"America/Los_Angeles",reducedMotion:"reduce",serviceWorkers:"block"});
    const errors=[];
    page.on("pageerror",error=>errors.push(error.message));
    page.setDefaultTimeout(12000);
    const shot=async label=>{if(out)await page.screenshot({path:out+"/"+width+"-"+label+".png",animations:"disabled"})};
    try{
      await page.clock.setFixedTime(new Date("2027-01-01T12:00:00+09:00"));
      await page.addInitScript(home=>localStorage.setItem("osan-home",JSON.stringify(home)),{
        name:"우리집",address:"경기도 오산시",lat:venue.lat+.0016,lon:venue.lon,dong:venue.dong,
      });
      await page.route("**/*",r=>{
        const url=new URL(r.request().url());
        if(url.origin!==base)return r.abort();
        if(url.pathname==="/api/nearby")return r.fulfill({json:{
          ...calendar,places:[],open_places:[],life_places:[],events:[],life:null,
        }});
        if(url.pathname.startsWith("/api/")&&!url.pathname.startsWith("/api/data/"))return r.fulfill({status:503,json:{}});
        return r.continue();
      });
      await page.goto(base,{waitUntil:"domcontentloaded"});
      const badge=page.locator(".news-count,.map-sign").filter({hasText:"오산시립미술관"}).locator(".news-badge");
      await badge.waitFor();
      assert.equal(await badge.innerText(),"2");
      await shot("badge");
      await badge.click();
      const articles=page.locator(".venue-article");
      await articles.first().waitFor();
      assert.equal(await articles.count(),2);
      await articles.filter({hasText:"인상주의"}).click();
      const sheet=page.locator(".detail-sheet");
      await sheet.getByText("오늘 휴관",{exact:true}).waitFor();
      assert.ok(await sheet.locator('a[href="tel:031-379-9940"]').isVisible());
      await shot("indoor");
      await page.goBack();
      await articles.filter({hasText:"SHOW CON"}).click();
      await sheet.locator(".life-content").waitFor();
      assert.match(await sheet.innerText(),/22:00/);
      assert.doesNotMatch(await sheet.innerText(),/오늘 휴관|신청|예매/);
      await shot("outdoor");
      await sheet.locator(".sheet-close").click();
      await badge.waitFor();
      await page.goto(base+"/#calendar/periods",{waitUntil:"domcontentloaded"});
      const entry=id=>sheet.locator('[data-entry="'+id+'"]');
      await entry("art-5926").waitFor();
      assert.match(await entry("art-5926").innerText(),/오늘 휴관/);
      const next=async month=>{
        await sheet.getByRole("button",{name:"다음 달",exact:true}).click();
        await sheet.getByText("2027년 "+month+"월",{exact:true}).waitFor();
      };
      await next(2);
      assert.equal(await entry("art-5926").count(),1);
      assert.equal(await entry("art-5443").count(),0);
      await next(3);
      assert.equal(await entry("art-5926").count(),0);
      await next(4);
      await next(5);
      assert.match(await entry("ev-002").innerText(),/개강 · 3개월 과정/);
      await entry("ev-002").click();
      await sheet.locator(".life-content").waitFor();
      const content=await sheet.innerText();
      assert.match(content,/2027\.03\.02 개강 · 3개월 과정/);
      assert.doesNotMatch(content,/2027\.05\.31|2027\.06\.01|마감일 저장/);
      assert.match(content,/2026\.12\.24 게시/);
      await shot("term");
      assert.deepEqual(errors,[]);
      console.log(width,"미술관 배지 2, 실내 신정 휴관·야외 조명, 월별 전시 종료와 3개월 과정 검증");
    }catch(error){
      await shot("failure");
      console.log(page.url(),(await page.locator("body").innerText()).slice(0,450));
      throw error;
    }finally{await page.close()}
  }
}finally{await browser.close()}
