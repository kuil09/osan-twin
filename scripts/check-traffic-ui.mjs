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
      return r.fulfill({json:{roads:[{road:"경부고속도로",speed:14},{road:"경기대로",speed:36},{road:"동부대로",speed:42}],stale,unavailable:false,fetchedAt:new Date(Date.now()-1200000).toISOString()}});
    });
    await page.route("**/api/cameras**",async r=>{
      if(!r.request().url().includes("?")) return r.fulfill({json:{available:true,items:[{id:"sample",name:"테스트 A",provider:"국가교통정보센터",lat:37.156,lon:127.087}]}});
      streams++;
      if(streams===2 || streams===4) await new Promise(resolve=>setTimeout(resolve,700));
      return r.fulfill({json:{url:null}});
    });
    const official="https://gits.gg.go.kr/web/trafficInfo/webMapInfo.do?opt=3";
    await page.route("https://gits.gg.go.kr/**",r=>r.request().url()===official
      ? r.fulfill({contentType:"text/html",body:"<p>Search</p>"}) : r.abort());
    const goto=path=>page.goto(base+path,{waitUntil:"domcontentloaded"});
    await goto("/");
    await page.locator(".home-clay-marker.home").waitFor();
    await page.locator(".road-legend").waitFor();
    await capture("initial");
    await click(page.locator(".traffic-controls button").first());
    await page.locator(".road-status").first().waitFor();
    await capture("status");
    const rows=await page.locator(".road-status").allTextContents();
    assert.deepEqual(rows,["경부고속도로14 km/h정체","경기대로36 km/h서행","동부대로42 km/h원활"]);
    assert.match(await page.locator(".traffic-view").innerText(),/색선이 없는 도로/);
    await click(page.locator(".traffic-actions button"));
    const a=page.locator(".traffic-view .today-row").first();
    const marker=page.getByRole("button",{name:"오산IC CCTV",exact:true});
    const current=page.locator(".camera-choice");
    for (let repeat=0;repeat<2;repeat++){
      await click(a);
      if(!repeat) await page.locator(".traffic-view [role=status]").filter({hasText:"열지 못했어요"}).waitFor();
      else await page.locator(".traffic-view [role=status]").filter({hasText:"불러오고"}).waitFor();
      assert.match(await page.locator(".camera-player figcaption").innerText(),/테스트 A.*국토교통부 국가교통정보센터/);
      assert.equal(await current.locator("b").innerText(),"테스트 A");
      if (!repeat) {
        const retry=page.getByRole("button",{name:"영상 다시 시도",exact:true});
        const waitRequest=page.waitForRequest(req=>req.url().includes("/api/cameras?id="));
        await click(retry);
        await waitRequest;
        await page.locator(".traffic-view [role=status]").filter({hasText:"불러오고"}).waitFor();
        await page.evaluate(()=>{
          Object.defineProperty(document,"hidden",{value:true,configurable:true});
          document.dispatchEvent(new Event("visibilitychange"));
          delete document.hidden;
          document.dispatchEvent(new Event("visibilitychange"));
        });
        await page.locator(".traffic-view [role=status]").filter({hasText:"중지"}).waitFor();
        assert.equal(streams,2);
        await click(retry);
        await page.locator(".traffic-view [role=status]").filter({hasText:"열지 못했어요"}).waitFor();
        await click(page.locator(".camera-open"));
        const dialog=page.locator(".camera-dialog");
        await dialog.waitFor();
        assert.equal(await dialog.locator("iframe").getAttribute("src"),official);
        assert.equal(await dialog.locator("b").innerText(),"테스트 A");
        assert.match(await dialog.locator("header small").innerText(),/국가교통정보센터.*같은 지점이 없을 수/);
        await click(dialog.getByRole("button",{name:"닫기"}));
        await dialog.waitFor({state:"detached"});
        await page.waitForFunction(()=>!history.state?.osanCameraViewer);
        assert.equal(await current.locator("b").innerText(),"테스트 A");
        assert.equal(await page.locator(".camera-player").count(),0);
        assert.equal(streams,3);
      }
      await click(marker);
      await current.waitFor();
      await page.waitForTimeout(repeat?900:300);
      assert.match(await current.innerText(),/오산IC/);
      assert.match(await current.locator("small").innerText(),/대원1동.*북오산IC와 구분/);
      assert.equal(await a.getAttribute("aria-pressed"),"false");
      assert.equal(await page.locator(".traffic-view :is([role=status],video)").count(),0);
    }
    assert.equal(streams,4);
    await capture("camera");
    assert.equal(await page.locator(".traffic-external").getAttribute("href"),"https://gits.gg.go.kr/web/trafficInfo/webMapInfo.do?opt=3");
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
    assert.deepEqual(errors,[]);
    console.log(width, touch?"touch":"mouse","road legend, layer, expiry, CCTV switch OK", {traffic,streams});
    await page.close();
  }
} finally { await browser.close(); }
