// node scripts/check-precipitation.mjs http://localhost:3000
// Optional SHOT_DIR saves the same camera in every weather. A fixed clock
// and intercepted city-wide responses keep the test independent of real rain.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright-core";

const root = new URL(process.argv[2] ?? "http://localhost:3000");
assert.ok(["localhost","127.0.0.1","[::1]","osan-twin.vercel.app"].includes(root.hostname));
const out = process.env.SHOT_DIR;
if (out) await mkdir(out,{recursive:true});
const browser = await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});

async function check(width, screen) {
  const home = screen==="home";
  const page = await browser.newPage({
    viewport:{width,height:width===390?844:764}, deviceScaleFactor:width===390?2:1,
    timezoneId:"Asia/Seoul",reducedMotion:"no-preference",serviceWorkers:"block",
  });
  const errors=[];
  page.setDefaultTimeout(25000);
  page.on("pageerror", e=>errors.push(e.message));
  page.on("console", msg=>{
    if ((msg.type()==="error" && /shader|webgl|framebuffer/i.test(msg.text())) || /WebGL: INVALID_OPERATION/.test(msg.text())) errors.push(msg.text().slice(0,200));
  });
  let now=Date.parse("2027-01-01T12:03:00+09:00");
  await page.clock.setFixedTime(now);
  await page.addInitScript(registered=>{
    if (registered) localStorage.setItem("osan-home",JSON.stringify({
      name:"테스트 집",lat:37.14796,lon:127.0697,dong:"중앙동",address:"경기도 오산시",
    }));
    // Count GPU work on the actual map, not DOM elements standing in for it.
    window.draws={fall:0,world:0,copies:0};
    const proto=WebGL2RenderingContext.prototype;
    for (const key of ["drawArrays","drawElements","drawElementsInstanced","drawArraysInstanced","copyTexSubImage2D"]) {
      const original=proto[key];
      proto[key]=function(...args) {
        if (this.canvas.classList.contains("map-canvas")) {
          if (key==="drawElementsInstanced" && args[1]===6 && args[4]>500) window.draws.fall++;
          else if (key==="copyTexSubImage2D") window.draws.copies++;
          else if (args[key.startsWith("drawArrays")?2:1]>1000) window.draws.world++;
        }
        return original.apply(this,args);
      };
    }
  },home);
  let current, requests=0;
  await page.route("**/*",route=>{
    const url=new URL(route.request().url());
    if (url.origin!==root.origin) return route.abort();
    const path=url.pathname;
    if (!path.startsWith("/api/") || path.startsWith("/api/data/") || ["/api/bus-stops","/api/places"].includes(path)) return route.continue();
    if (path==="/api/live") {
      requests++;
      return current ? route.fulfill({json:{weather:current}}) : route.fulfill({status:503});
    }
    if (path==="/api/traffic") return route.fulfill({json:{
      fetchedAt:new Date(now).toISOString(),unavailable:false,stale:false,
      roads:[{road:"경기대로",speed:45},{road:"성호대로",speed:12}],
    }});
    return route.fulfill({status:503});
  });
  const counts=()=>page.evaluate(()=>({...window.draws}));
  const visible=()=>page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
  const shot=async name=>{
    if (out) await page.screenshot({path:out+"/"+screen+"-"+width+"-"+name+".png",animations:"disabled",scale:"css"});
  };
  const animation=async (active,label)=>{
    const before=await counts();
    if (active) await page.waitForFunction(start=>window.draws.fall>=start+3,before.fall);
    await page.waitForTimeout(420);
    const after=await counts();
    assert.equal(after.fall>before.fall,active,label+" precipitation");
    assert.equal(after.world,before.world,label+" idle city");
    assert.equal(after.copies,before.copies,label+" idle recaptures");
  };
  const choices=home ? [
    ["clear","맑음",0,0],["rain","비",1,4],["snow","눈",3,2],["sleet","진눈깨비",2,2],
    ["clear","맑음",0,0],["rain","빗방울",5,0],
  ] : [["snow","눈",3,1]];
  for (const [i,[kind,label,pty,mm]] of choices.entries()) {
    if (i) now+=16*60_000;
    current={source:"kma",estimated:false,observed_at:new Date(now).toISOString(),label,kma_pty:pty,
      precipitation_mm:mm,precipitation_interval_s:3600,wind_ms:4,hourly:[],days:[],temp_c:2};
    if (!i) {
      await page.goto(new URL(screen==="city"?"/map":"/",root).href,{waitUntil:"domcontentloaded"});
      if (home) await page.locator(".home-clay-marker.home").waitFor({timeout:45000});
      await page.waitForFunction(()=>window.draws.world>0,null,{timeout:45000});
      await page.evaluate(()=>{window.originalMap=document.querySelector("canvas.map-canvas")});
    } else {
      await page.clock.setFixedTime(now);
      await visible();
    }
    await page.locator(".map-wrap.weather-"+kind).waitFor();
    await page.waitForTimeout(i?850:1850);
    await animation(kind!=="clear",label);
    assert.equal(requests,i+1,"one weather request per refresh");
    assert.ok(await page.evaluate(()=>window.originalMap?.isConnected),"map should not remount");
    assert.equal(await page.locator(".map-wrap canvas").count(),1);
    await shot(i+"-"+kind);
    if (i===1 || i===2) {
      await page.emulateMedia({reducedMotion:"reduce"});
      await page.waitForTimeout(850);
      await animation(false,"reduce");
      await page.emulateMedia({reducedMotion:"no-preference"});
      await page.waitForTimeout(850);
      await animation(true,"resume");
    }
  }
  if (home) {
    const label=page.locator(".home-clay-marker.home");
    const box=await label.boundingBox();
    const x=box.x+box.width/2, y=box.y+box.height/2;
    await page.mouse.move(x,y);
    await page.mouse.down();
    await page.mouse.move(x+67,y+12,{steps:5});
    await page.waitForTimeout(900);
    await animation(true,"pointer held still");
    await page.mouse.up();
    await page.waitForTimeout(550);
    assert.ok((await label.boundingBox()).x>box.x+24,"drag moved home");
    assert.equal(await page.locator(".detail-sheet").count(),0);
    await page.mouse.wheel(0,-110);
    await page.waitForTimeout(950);
    await animation(true,"after zoom");
    await label.click();
    await page.getByRole("heading",{name:"우리집 고정 장소"}).waitFor();
    await page.locator(".sheet-close").first().click();
  }
  if (screen==="register") {
    // Releasing the old GL resources before restore matters when a mobile
    // browser reclaims the context in the background and changes orientation.
    await page.evaluate(()=>{
      Object.defineProperties(document,{
        hidden:{value:true,configurable:true},
        visibilityState:{value:"hidden",configurable:true},
      });
    });
    await visible();
    await page.waitForTimeout(500);
    await animation(false,"hidden tab");
    await page.evaluate(()=>{delete document.hidden;delete document.visibilityState});
    await visible();
    await page.waitForTimeout(950);
    await animation(true,"resumed tab");
    const supportsLoss=await page.evaluate(()=>{
      window.loss=window.originalMap.getContext("webgl2").getExtension("WEBGL_lose_context");
      window.loss?.loseContext();
      return !!window.loss;
    });
    if (supportsLoss) {
      await page.waitForTimeout(450);
      await page.setViewportSize({width:486,height:755});
      await page.waitForTimeout(500);
      await animation(false,"context lost");
      const start=await counts();
      await page.evaluate(()=>window.loss.restoreContext());
      await page.waitForFunction(n=>window.draws.fall>=n+6,start.fall);
      await animation(true,"context restored");
    }
    await page.setViewportSize({width:1920,height:1200});
    await page.waitForTimeout(1400);
    const size=await page.evaluate(()=>window.originalMap.width*window.originalMap.height);
    assert.ok(size>0 && size<=1_600_000,"mobile DPR budget");
    await animation(true,"resized");
  }
  // An outage must never pin a stale shower to the map on tab restore.
  current=undefined;
  now+=121*60_000;
  await page.clock.setFixedTime(now);
  await visible();
  await page.locator(".map-wrap.weather-clear").waitFor();
  await page.waitForTimeout(1000);
  await animation(false,"expired");
  assert.equal(requests,choices.length+1);
  assert.deepEqual(errors,[]);
  console.log(width,screen,"weather transitions, gestures, idle rendering and expiry OK");
  await page.close();
}

try {
  await check(390,"home");
  await check(1140,"home");
  await check(390,"register");
  await check(1140,"city");
} finally {
  await browser.close();
}
