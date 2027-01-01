// node scripts/check-traffic-ui.mjs 3372 [existing-screenshot-directory]
// Local fixtures only. No ITS quota, camera stream or home data needed.
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";

const port=Number(process.argv[2] ?? 3000);
assert(Number.isInteger(port) && port>0 && port<65536);
const base="http://localhost:"+port, out=process.argv[3];
const browser=await chromium.launch({channel:"chrome"});
try {
  for (const width of [390,1280,320]) {
    const touch=width<820;
    const page=await browser.newPage({viewport:{width,height:width===320?640:touch?844:800},hasTouch:touch,timezoneId:"Asia/Seoul"});
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    const click=el=>touch?el.tap():el.click();
    const capture=async name=>{
      await page.waitForTimeout(400);
      if(out) await page.screenshot({path:join(out,`traffic-${port}-${width}-${name}.png`)});
    };
    page.setDefaultTimeout(8000);
    // Public highway junction, deliberately aligned with a listed CCTV.
    await page.addInitScript(()=>localStorage.setItem("osan-home",JSON.stringify({lat:37.14331667,lon:127.07816389,name:"오산IC",address:"경기대로",dong:"대원1동"})));
    let traffic=0,streams=0,stale=false;
    await page.route("**/api/**",r=>new URL(r.request().url()).pathname.startsWith("/api/data/")
      ? r.continue() : r.fulfill({status:503,json:{}}));
    await page.route("**/api/its**",r=>r.fulfill({json:{events:null}}));
    await page.route("**/api/traffic**",r=>{
      traffic++;
      return r.fulfill({json:{roads:[{road:"경부고속도로",speed:14},{road:"경기대로",speed:36},{road:"동부대로",speed:42}],stale,unavailable:false,fetchedAt:new Date(Date.now()-120000).toISOString()}});
    });
    await page.route("**/api/cameras**",async r=>{
      if(!r.request().url().includes("?")) return r.fulfill({json:{available:true,items:[{id:"sample",name:"테스트 A",provider:"국가교통정보센터",lat:37.18,lon:127.024}]}});
      streams++;
      if(streams===2 || streams===4) await new Promise(resolve=>setTimeout(resolve,700));
      return r.fulfill({json:{url:null}});
    });
    const official="https://mylink.kr/cctv/17358#cctv-gits-17358";
    await page.route("https://mylink.kr/cctv/**",r=>r.fulfill({contentType:"text/html",body:"<p>Selected point</p>"}));
    const goto=path=>page.goto(base+path,{waitUntil:"domcontentloaded"});
    await goto("/");
    await page.locator(".home-clay-marker.home").waitFor();
    await page.locator(".road-legend").waitFor();
    await capture("initial");
    const entry=page.locator(".traffic-controls button");
    assert.equal(await entry.count(),1);
    assert.equal(await entry.getAttribute("aria-label"),"도로 상황·CCTV");
    await click(entry);
    await page.locator(".road-status").first().waitFor();
    await capture("status");
    const rows=await page.locator(".road-status").allTextContents();
    assert.deepEqual(rows,["경기대로 (국도 1호선)36 km/h서행","경부고속도로14 km/h정체","동부대로42 km/h원활"]);
    assert.equal(await page.locator(".traffic-overview .camera-list button").count(),19);
    assert.equal(await page.locator(".daily-brief:visible,.home-top:visible,.camera-player").count(),0);
    assert.equal(new URL(page.url()).hash,"#traffic");
    assert.match(await page.locator(".traffic-view").innerText(),/색선이 없는 도로/);
    const group=page.locator(".road-group").filter({hasText:"수도권제2순환선"});
    await click(group.locator("summary"));
    const chosen=group.getByText("세교지하차도3",{exact:true});
    await chosen.scrollIntoViewIfNeeded();
    const scroll=()=>page.locator(".detail-sheet").evaluate(e=>e.scrollTop);
    const position=await scroll();
    await click(chosen);
    await page.locator(".camera-choice b").filter({hasText:"세교지하차도3"}).waitFor();
    assert.equal(new URL(page.url()).hash,"#cctv/segyo-underpass-3");
    await click(page.locator(".detail-sheet .sheet-back"));
    await chosen.waitFor();
    assert.equal(new URL(page.url()).hash,"#traffic");
    assert.ok(Math.abs(await scroll()-position)<2);
    assert.equal(await page.locator(".camera-player").count(),0);
    streams=0;
    await click(page.locator(".road-junctions button").first());
    const marker=page.getByRole("button",{name:"오산IC CCTV",exact:true});
    const current=page.locator(".camera-choice");
    const failed=page.locator(".traffic-view [role=status]").filter({hasText:"열지 못했어요"});
    await page.frameLocator(".camera-viewport iframe").getByText("Selected point").waitFor();
    assert.equal(streams,0);
    await click(page.locator(".camera-list").getByText("테스트 A",{exact:true}));
    await failed.waitFor();
    assert.equal(streams,1);
    assert.match(await page.locator(".camera-player figcaption").innerText(),/테스트 A.*국토교통부 국가교통정보센터/);
    assert.equal(await current.locator("b").innerText(),"테스트 A");
    const retry=page.getByRole("button",{name:"영상 다시 시도",exact:true});
    const reload=async()=>{
      const pending=page.waitForRequest(req=>req.url().includes("/api/cameras?id="));
      await click(retry);
      await pending;
      await page.locator(".traffic-view [role=status]").filter({hasText:"불러오고"}).waitFor();
    };
    await reload();
    await page.evaluate(()=>{
      Object.defineProperty(document,"hidden",{value:true,configurable:true});
      document.dispatchEvent(new Event("visibilitychange"));
      delete document.hidden;
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await page.locator(".traffic-view [role=status]").filter({hasText:"중지"}).waitFor();
    assert.equal(streams,2);
    assert.equal(await page.locator(".camera-player,iframe").count(),0);
    await click(page.getByRole("button",{name:"다시 연결",exact:true}));
    await failed.waitFor();
    assert.equal(streams,3);
    await reload();
    await click(marker);
    await current.filter({hasText:"오산IC"}).waitFor();
    await page.waitForTimeout(900);
    assert.match(await current.locator("small").innerText(),/대원1동.*경기도교통정보센터/);
    assert.equal(await page.locator(".traffic-view :is([role=status],video)").count(),0);
    assert.equal(await page.locator(".camera-viewport iframe").getAttribute("src"),official);
    assert.equal(streams,4);
    await capture("camera");
    assert.equal(await page.locator(".camera-credit a").getAttribute("href"),official);
    assert.equal(traffic,1);

    await goto("/map");
    const legend=page.locator(".map-feed.with-roads");
    await legend.waitFor();
    await page.locator(".map-labels button").first().waitFor();
    await capture("map");
    assert.match(await legend.innerText(),/도로 \d{2}:\d{2}/);
    assert.equal(await legend.locator(".road-legend i").count(),3);
    const collisions=await legend.evaluate(el=>{
      const r=el.getBoundingClientRect();
      const candidates=document.querySelectorAll(".map-labels button,.map-tools,.map-route-select,.map-zoom,.map-reset,.map-village-toggle");
      return [...candidates].filter(o=>{
        const b=o.getBoundingClientRect();
        return Math.min(r.right,b.right)>Math.max(r.left,b.left) && Math.min(r.bottom,b.bottom)>Math.max(r.top,b.top);
      }).map(o=>o.className);
    });
    assert.deepEqual(collisions,[]);
    if(touch) await click(page.locator(".map-layer-toggle"));
    const roads=page.locator(".map-tools label").filter({hasText:"도로·철도"});
    await click(roads);
    await legend.waitFor({state:"detached"});
    await click(roads);
    await legend.waitFor();
    assert.equal(traffic,2);
    stale=true;
    await goto("/map");
    await page.locator(".map-labels button").first().waitFor();
    assert.equal(await legend.count(),0);
    await goto("/#traffic");
    await page.locator(".road-summary").filter({hasText:"최근 10분"}).waitFor();
    assert.equal(await page.locator(".road-status,.camera-player").count(),0);
    assert.equal(await page.locator(".traffic-overview .camera-list button").count(),19);
    await click(page.locator(".road-junctions button").last());
    await page.locator(".camera-choice b").filter({hasText:"운암교차로"}).waitFor();
    await click(page.locator(".detail-sheet .sheet-close"));
    await entry.waitFor();
    assert.equal(await page.locator(".camera-player").count(),0);
    assert.deepEqual(errors,[]);
    console.log(width, touch?"touch":"mouse","road legend, layer, expiry, CCTV switch OK", {traffic,streams});
    await page.close();
  }
} finally { await browser.close(); }
