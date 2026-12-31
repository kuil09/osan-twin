// node scripts/check-visible-refresh.mjs http://localhost:3000
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const base=process.argv[2]??"http://localhost:3000";
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const page=await browser.newPage({timezoneId:"Asia/Seoul",viewport:{width:390,height:844}});
page.setDefaultTimeout(16000);
const errors=[];
page.on("pageerror",e=>errors.push(e.message));
const home={lat:37.1360167,lon:127.0823167,name:"우리집",address:"경기도 오산시",dong:"대원2동"};
const stamp="2026-12-31T09:50:00+09:00";
const feed={fetchedAt:stamp,stale:false,unavailable:false,roads:[{road:"남부대로",speed:6}]};
const incident={fetched_at:stamp,stale:false,items:[{lat:home.lat,lon:home.lon,message:"시험 통제",road:"남부대로"}]};
const visible=()=>page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
try {
  await page.addInitScript(v=>localStorage.setItem("osan-home",JSON.stringify(v)),home);
  const fixture=await (await page.request.post(base+"/api/nearby",{form:{lat:String(home.lat),lon:String(home.lon)}})).json();
  const counts={events:0,traffic:0,near:0};
  let release;
  const wait=new Promise(ok=>release=ok);
  await page.route("**/api/nearby",async route=>{
    const i=++counts.near;
    if(i===2) await wait;
    await route.fulfill({json:fixture});
  });
  // No real incidents, location feeds, route predictions or traffic quota.
  await page.route("**/api/traffic",route=>{counts.traffic++;return route.fulfill({json:feed})});
  await page.route("**/api/its?only=events",route=>{
    counts.events++;
    return route.fulfill({json:{events:counts.events===1?incident:{...incident,items:[]}}});
  });
  await page.route(/\/api\/(arrivals|buses|feeds|live|places)(\?|$)/,r=>r.fulfill({status:503,body:"{}"}));
  await page.clock.install({time:new Date("2026-12-31T09:58:00+09:00")});
  const initial=page.waitForResponse("**/api/nearby");
  await page.goto(base,{waitUntil:"domcontentloaded"});
  const brief=page.locator(".daily-brief");
  await initial;
  await brief.locator(".brief-stop").first().waitFor();
  const legend=page.locator(".road-legend");
  await legend.waitFor();
  const today=page.getByRole("button",{name:"지금 주변",exact:true});
  await today.click();
  const row=page.locator("p.today-row").filter({hasText:"시험 통제"});
  await row.waitFor();
  assert.equal(counts.events,1);
  await page.clock.fastForward(61_000);
  await visible();await visible();
  assert.equal(counts.near,2);
  const refreshed=page.waitForResponse("**/api/nearby");
  release();
  await refreshed;
  await page.clock.fastForward(61_000);
  await row.waitFor({state:"hidden"});
  await today.click();
  await legend.waitFor({state:"hidden"});
  await today.click();
  assert.equal(await row.count(),0);
  const cleared=counts.events<2?page.waitForResponse("**/api/its?only=events"):null;
  await page.clock.fastForward(3*60_000);
  await cleared;
  await page.waitForFunction(()=>document.body.innerText.indexOf("시험 통제") === -1);
  assert.ok(counts.events>=2);
  assert.ok(counts.traffic>=2);
  assert.deepEqual(errors,[]);
  console.log("Controlled slow response, refocus, cached notices, expiry and incident removal OK",counts);
} catch(e){console.log(errors,(await page.locator("body").innerText()).slice(0,550));throw e}
finally { await browser.close() }
