// Simulated failures are intercepted in Chrome only.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright-core";
const root=process.argv[2] || "http://localhost:3000";
const out=process.env.SHOT_DIR;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const home={lat:37.159429,lon:127.076737,name:"우리집",address:"경기도 오산시",dong:"중앙동"};
try {
  for(const width of [320,390]){
    const page=await browser.newPage({viewport:{width,height:width===320?640:844},timezoneId:"Asia/Seoul",reducedMotion:"reduce"});
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(18000);
    const shot=async id=>{if(out)await page.screenshot({path:out+"/"+width+"-"+id+".png",animations:"disabled"})};
    const sheet=page.locator(".detail-sheet");
    const close=sheet.locator(".sheet-close");
    const button=(name)=>page.getByRole("button",{name,exact:true}).first();
    const storage=()=>page.evaluate(()=>localStorage.getItem("osan-home"));
    const query=()=>page.locator(".register-sheet .home-title").innerText();
    const view=async locator=>{
      await locator.waitFor();
      const rect=await locator.boundingBox();
      const screen=page.viewportSize();
      assert.ok(rect.x>=-1 && rect.y>=0 && rect.x+rect.width<=screen.width+1 && rect.y+rect.height<=screen.height+1,JSON.stringify(rect));
      assert.ok(await locator.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      }),"element covered "+(await locator.innerText()));
    };
    await page.route("**/api/cameras**",r=>r.fulfill({json:{items:[]}}));
    await page.route("https://mylink.kr/cctv/**",r=>r.fulfill({contentType:"text/html",body:"<p>Official CCTV</p>"}));
    const cameras=async mode=>{
      const stored=await storage();
      const original=mode==="home"?null:await query();
      await button("도로 상황·CCTV").click();
      const options=sheet.locator(".camera-list button");
      await options.first().waitFor();
      for (const choice of [options.first(), options.last()]){
        const label=await choice.locator("b").innerText();
        await choice.scrollIntoViewIfNeeded();
        if(mode==="home")await choice.click();
        else await choice.press("Enter");
        const area=sheet.locator(".camera-choice");
        await area.filter({hasText:label}).waitFor();
        await page.waitForFunction(()=>document.activeElement?.classList.contains("camera-choice"));
        await view(area.locator("b"));
        await view(sheet.locator(".camera-credit button"));
        await sheet.frameLocator(".camera-viewport iframe").getByText("Official CCTV").waitFor();
        await view(close);
        await page.locator(".home-clay-marker.selected-place").filter({hasText:label}).waitFor();
      }
      await shot(mode);
      if(mode==="edit"){
        await page.goBack();
        await page.locator(".traffic-overview").waitFor();
        assert.equal(await sheet.locator("iframe,video").count(),0);
        await page.goBack();
      }
      else await close.click();
      await sheet.waitFor({state:"hidden"});
      if(original)assert.equal(await query(),original);
      assert.equal(await storage(),stored);
    };
    try{
      await page.clock.setFixedTime(new Date("2026-12-31T10:00:00+09:00"));
      await page.goto(root,{waitUntil:"domcontentloaded"});
      await cameras("register");
      await page.evaluate(v=>localStorage.setItem("osan-home",JSON.stringify(v)),home);
      let calls=0;
      await page.route("**/api/nearby",r=>++calls===1?r.fulfill({status:503,body:"{}"}):r.continue());
      await page.reload({waitUntil:"domcontentloaded"});
      await page.locator(".daily-brief").getByText(/다시 시도/).waitFor();
      await page.locator(".brief-health").click();
      await sheet.getByText("다시 시도",{exact:true}).waitFor();
      assert.doesNotMatch(await sheet.innerText(),/찾고 있어요|등록된 곳이 없어요/);
      await shot("failed-lookup");
      await sheet.getByText("다시 시도",{exact:true}).click();
      await sheet.locator(".health-row").first().waitFor();
      assert.equal(calls,2);
      await close.click();
      await page.locator(".brief-stop").waitFor();
      await cameras("home");
      await button("집 위치 변경").click();
      await cameras("edit");
      await button("취소").click();
      await page.locator(".daily-brief").waitFor();
      assert.deepEqual(errors,[]);
      console.log(width,"503 + retry and CCTV focus/close/back across registration, home and edit OK");
    }catch(e){
      await shot("failed");
      console.log((await page.locator("body").innerText()).slice(-510),errors);throw e;
    }finally{await page.close()}
  }
} finally { await browser.close(); }
