// node scripts/check-visit-transfer.mjs https://osan-twin.vercel.app
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
const url=process.argv[2] || "http://localhost:3000";
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const out=process.env.SHOT_DIR;
if(out)await mkdir(out,{recursive:true});
try {
  for(const width of [320,390,1280]) {
    const page=await browser.newPage({viewport:{width,height:840},timezoneId:"Asia/Seoul",reducedMotion:"reduce"});
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(14000);
    await page.addInitScript(()=>localStorage.setItem("osan-home",JSON.stringify({
      name:"우리집",lat:37.159429,lon:127.076737,dong:"중앙동",address:"오산시"
    })));
    await page.clock.setFixedTime(new Date("2026-12-31T11:00:00+09:00"));
    const panel=page.locator(".site-panel");
    const click=name=>panel.getByRole("button",{name,exact:true}).click();
    const check=async id=>{
      const overflow=await panel.evaluate(el=>el.scrollWidth-el.clientWidth);
      assert.ok(overflow<=1,id+" width "+width+" overflow "+overflow);
      if(out && width<400)await page.screenshot({path:out+"/"+width+"-"+id+".png",animations:"disabled"});
    };
    try {
      await page.goto(url+"/#site-osan-station",{waitUntil:"domcontentloaded"});
      await click("시외·공항버스");
      const transfer=panel.locator(".station-transfer");
      assert.match(await transfer.innerText(),/환승센터 2층/);
      assert.equal(await transfer.locator('a[href="tel:1688-0689"]').count(),1);
      await click("김포공항");
      assert.match(await transfer.innerText(),/첫차/);
      await click("내일 보기");
      assert.equal(await transfer.locator("time").getAttribute("datetime"),"2027-01-01");
      await click("인천공항");
      await transfer.locator("summary").click();
      assert.match(await transfer.innerText(),/05:10/);
      assert.match(await transfer.locator('a[href*="bustago"]').getAttribute("href"),/^https:\/\//);
      await check("transfer");
      for(const [slug,fragment] of [["idream","6~8일"],["miniature-village","현장 발권"]]) {
        await page.goto(url+"/#site-osan-"+slug,{waitUntil:"domcontentloaded"});
        const visit=panel.getByRole("region",{name:"가족 방문 준비"});
        await visit.getByText(/2027년 1월 운영/).waitFor();
        assert.ok((await visit.innerText()).includes(fragment));
        await visit.scrollIntoViewIfNeeded();
        await check(slug);
      }
      assert.deepEqual(errors,[]);
      console.log(width,"transfer date, terminal, family operation and width OK");
    }catch(e){
      if(out)await page.screenshot({path:out+"/failed.png"});
      console.log((await page.locator("body").innerText()).slice(-900),errors);throw e;
    }finally{await page.close()}
  }
}finally{await browser.close()}
