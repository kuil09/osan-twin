// node scripts/check-home-preload.mjs http://localhost:3000
// Drop dynamic feeds, never send a location, keep the real production chunks and map data.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";

const base=new URL(process.argv[2]??"http://localhost:3000").origin;
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try {
  for (const [path,mode] of [["/","gzip"],["/","plain"],["/","retry"],["/#calendar/periods","link"],
    ["/#cctv/osan-ic","link"],["/map","map"],["/sources","none"]]) {
    const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:"Asia/Seoul",
      isMobile:true,hasTouch:true,serviceWorkers:"block",reducedMotion:"reduce"});
    const errors=[],requests=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(24000);
    if(mode==="plain") await page.addInitScript(()=>Object.defineProperty(window,"DecompressionStream",{value:undefined}));
    try {
      await page.route("**/*",r=>{
        const url=new URL(r.request().url());
        if(url.origin!==base) return r.abort();
        if(!url.pathname.startsWith("/api/")) return r.continue();
        if(!url.pathname.startsWith("/api/data/"))return r.fulfill({status:503,json:{}});
        if(url.pathname.endsWith("/buildings.geojson")) {
          requests.push(url.search);
          if(mode==="retry" && requests.length===1)return r.fulfill({status:503,json:{}});
        }
        return r.continue();
      });
      await page.goto(base+path,{waitUntil:"domcontentloaded"});
      if(mode==="none") {
        await page.locator("#map-data").waitFor();
        assert.deepEqual(requests,[]);
      } else {
        if(mode==="retry") {
          const retry=page.getByRole("button",{name:"지도 다시 불러오기"});
          const ready=page.locator(".home-save:enabled").filter({hasText:"집 등록"});
          await retry.or(ready).first().waitFor();
          if(await retry.isVisible())await retry.click();
          await ready.waitFor();
        }
        await page.locator("canvas.map-canvas").waitFor({state:"attached"});
        await page.locator(".map-status").waitFor({state:"hidden"});
        await page.waitForFunction(()=>document.querySelector(".map-labels button"));
        assert.equal(requests.length,mode==="retry"?2:1,mode+" "+requests);
        const expected = mode === "plain" ? /^\?view=map&v=[a-f0-9]{24}$/ : /^\?view=map&format=gzip&v=[a-f0-9]{24}$/;
        assert.match(requests[0], expected);
        assert.equal(new Set(requests).size, 1);
      }
      const hint=page.locator('link[rel="preload"][href^="/api/data/"]');
      const prefetched=["gzip","retry"].includes(mode);
      assert.equal(await hint.count(),prefetched?1:0);
      if(prefetched) {
        assert.equal(await hint.getAttribute("fetchpriority"),"low");
        assert.equal(await hint.getAttribute("as"),"fetch");
        assert.equal(await hint.getAttribute("referrerpolicy"),"no-referrer");
        assert.equal(await hint.getAttribute("href"), "/api/data/buildings.geojson" + requests[0]);
      }
      if(mode==="gzip") assert.equal(await page.evaluate(()=>performance.getEntriesByType("resource")
        .find(e=>e.name.includes("/api/data/buildings.geojson"))?.initiatorType),"link");
      assert.deepEqual(errors,[]);
      console.log(path,mode,requests.length,"건물 파일 요청·사전 요청·재시도 OK");
    } finally {await page.close()}
  }
} finally {await browser.close()}
