// node scripts/check-home-recovery.mjs http://localhost:3000
import assert from "node:assert/strict";
import {chromium} from "playwright-core";

const base=process.argv[2] || "http://localhost:3000";
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const context=await browser.newContext({viewport:{width:375,height:690},isMobile:true,hasTouch:true,locale:"ko-KR",
  permissions:["geolocation"],geolocation:{latitude:37.159429,longitude:127.076737,accuracy:25}});
const page=await context.newPage();
const errors=[],coords=[];
page.setDefaultTimeout(30000);
page.on("pageerror",e=>errors.push(e.message));
page.on("request",r=>{if (new URL(r.url()).pathname==="/api/nearby") coords.push(r.postData())});
const retry=page.getByRole("button",{name:"지도 다시 불러오기"});
const save=page.locator(".register-sheet .home-save:enabled").filter({hasText:/집 등록|이 위치로 변경/});
const input=page.locator(".finder-field input");
const pick=page.locator(".home-search");
const gps=page.locator(".home-locate");
const preview=page.locator(".register-preview");
const home=page.locator(".home-chip strong");

try {
  await page.addInitScript(()=>{
    const original=HTMLCanvasElement.prototype.getContext;
    window.webglBlocked=true;
    HTMLCanvasElement.prototype.getContext=function(type,...args) {
      if (window.webglBlocked && type==="webgl2") return null;
      return original.call(this,type,...args);
    };
  });
  await page.goto(base,{waitUntil:"domcontentloaded"});
  await retry.waitFor();
  assert.equal(await save.count(),0);
  await page.evaluate(()=>window.webglBlocked=false);
  await retry.click();
  await save.waitFor();
  await gps.click();
  await preview.getByText(/예상 오차 25m/).waitFor();
  const canLose=await page.evaluate(()=>{
    window.webglLoss=document.querySelector("canvas.map-canvas").getContext("webgl2").getExtension("WEBGL_lose_context");
    window.webglLoss?.loseContext();
    return !!window.webglLoss;
  });
  if(canLose) {
    await retry.waitFor();
    assert.equal(await save.count(),0);
    await page.evaluate(()=>window.webglLoss.restoreContext());
    await save.waitFor();
    await preview.getByText(/예상 오차 25m/).waitFor();
  }
  assert.equal(coords.length,0);
  console.log("WebGL initialization failure, retry, native synthetic position, context recovery",canLose);

  // Exercise the split chunk's error and retry path without baking a hashed filename into the test.
  await page.waitForLoadState("load");
  const listener=async route=>route.request().resourceType()==="script" ? route.abort() : route.continue();
  await page.route("**/_next/static/chunks/*.js",listener);
  await pick.click();
  await input.fill("푸르지오");
  await page.locator(".home-result").filter({hasText:"대우푸르지오"}).waitFor();
  const reload=page.locator(".finder-body [role=alert] button");
  await reload.waitFor();
  await page.unroute("**/_next/static/chunks/*.js",listener);
  await reload.click();
  await input.fill("경기도 오산시 경기대로 107 (원동)");
  await page.locator(".home-result").filter({hasText:"경기대로 107"}).first().click();
  await preview.getByText("경기대로 107").waitFor();
  assert.equal(coords.length,0);
  assert.equal(await page.evaluate(()=>localStorage.getItem("osan-home")),null);
  console.log("local apartment fallback and address retry OK");

  const first=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/nearby");
  await save.click();
  await home.getByText("경기대로 107").waitFor();
  await first;
  const other=await context.newPage();
  try {
    await other.goto(new URL("/sources",base).href,{waitUntil:"domcontentloaded"});
    const next={lat:37.137443,lon:127.082288,dong:"대원2동",name:"대우푸르지오",address:"남부대로 411-15 (원동)"};
    await other.evaluate(home=>localStorage.setItem("osan-home",JSON.stringify(home)),next);
    await home.getByText("대우푸르지오").waitFor();
    await page.locator(".home-chip .edit-house").click();
    await save.waitFor();
    await page.evaluate(()=>Object.defineProperty(navigator,"geolocation",{value:{
      getCurrentPosition(resolve){window.oldLocation=resolve}
    }}));
    await gps.click();
    await page.locator(".pin-help").getByText(/현재 위치를 찾고/).waitFor();
    await other.evaluate(()=>localStorage.removeItem("osan-home"));
    await page.getByRole("button",{name:"집 등록",exact:true}).waitFor();
    const before=coords.length;
    await page.evaluate(()=>window.oldLocation({coords:{latitude:37.159429,longitude:127.076737,accuracy:6}}));
    await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
    await page.waitForTimeout(550);
    assert.equal(await page.evaluate(()=>localStorage.getItem("osan-home")),null);
    assert.doesNotMatch(await preview.innerText(),/대우푸르지오|예상 오차|현재 위치를 찾고/);
    assert.ok(await save.isVisible());
    assert.equal(coords.length,before);
    console.log("cross-tab update and deletion invalidate pending geolocation and stale requests OK");
  } finally {await other.close()}
  assert.deepEqual(errors,[]);
} finally {await browser.close()}
