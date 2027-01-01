// node scripts/check-base-recovery.mjs http://localhost:3000
// Fail one terrain request in the browser. No live provider requests.
import {chromium} from "playwright-core";
import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
const base=new URL(process.argv[2]??"http://localhost:3000").origin;
const out=process.env.SHOT_DIR;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try{
  for(const path of ["/map","/"])for(const width of [320,1280]){
    const page=await browser.newPage({viewport:{width,height:width===320?568:900},reducedMotion:"reduce",
      hasTouch:width<600,isMobile:width<600,timezoneId:"Asia/Seoul",serviceWorkers:"block"});
    const errors=[];
    page.on("pageerror",err=>errors.push(err.message));
    const url=new URL(path,base);
    let attempts=0;
    page.setDefaultTimeout(18000);
    await page.route("**/*",r=>{
      const u=new URL(r.request().url());
      if(u.origin!==base)return r.abort();
      if(u.pathname==="/api/data/terrain.json" && ++attempts===1)return r.fulfill({status:503,json:{}});
      if(u.pathname.startsWith("/api/")&&!u.pathname.startsWith("/api/data/"))return r.fulfill({status:503,json:{}});
      return r.continue();
    });
    const shot=async phase=>{if(out)await page.screenshot({path:out+"/"+width+"-"+(path==="/"?"home":"map")+"-"+phase+".png"})};
    try{
      await page.goto(url.href,{waitUntil:"domcontentloaded"});
      const retry=page.getByRole("button",{name:"지도 다시 불러오기"});
      await retry.waitFor();
      await shot("error");
      assert.equal(attempts,1);
      if(path==="/"){
        assert.equal(await page.getByRole("button",{name:"집 등록",exact:true}).count(),0);
        await page.getByRole("button",{name:"일정·공지",exact:true}).click();
        await page.locator(".calendar-sheet").waitFor();
        await page.goBack();
        await retry.waitFor();
        assert.equal(await page.evaluate(()=>localStorage.getItem("osan-home")),null);
        assert.equal(attempts,1);
      }
      await retry.click();
      if(path==="/") await page.waitForFunction(()=>document.querySelector(".home-save:not([disabled])")?.textContent==="집 등록");
      else await page.waitForFunction(()=>!document.querySelector(".map-status") &&
        document.querySelectorAll(".map-labels button").length>0);
      assert.equal(attempts,2);
      assert.equal(await page.locator("canvas.map-canvas").count(),1);
      assert.equal(await retry.count(),0);
      await shot("ok");
      assert.deepEqual(errors,[]);
      console.log(path,width,"최초 503 · 수동 복구 · 캔버스 하나 OK");
    }catch(e){await shot("failed");throw e}
    finally{await page.close()}
  }
}finally{await browser.close()}
