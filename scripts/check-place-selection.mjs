// node scripts/check-place-selection.mjs http://localhost:3486 [--webkit]
import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {chromium,webkit} from "playwright-core";

const base=new URL(process.argv[2] || "http://localhost:3486");
assert.ok(["localhost","127.0.0.1"].includes(base.hostname) || base.origin==="https://osan-twin.vercel.app");
const touch=process.argv.includes("--webkit");
const browser=touch ? await webkit.launch() :
  await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const out=process.env.SHOT_DIR;
if(out) await mkdir(out,{recursive:true});
const page=await browser.newPage({viewport:{width:1280,height:820},hasTouch:true,reducedMotion:"reduce",
  locale:"ko-KR",timezoneId:"Asia/Seoul",serviceWorkers:"block"});
const errors=[], sent=[];
page.on("pageerror",e=>errors.push(e.message));
page.on("request",r=>{
  if(/^\/api\/(nearby|neighborhood)$/.test(new URL(r.url()).pathname)) sent.push(r.method());
});
page.setDefaultTimeout(18000);
const shot=async name=>{if(out)await page.screenshot({path:out+"/"+name+".png",animations:"disabled"})};
const tap=async loc=>touch?loc.tap():loc.click();
const draft=page.locator(".register-preview .home-title");
const sheet=page.locator(".home-sheet.detail-sheet");
const close=async()=>{
  await tap(page.locator(".home-sheet .sheet-close").first());
  await draft.waitFor();
};
const detail=async name=>{
  await sheet.getByRole("heading",{name,exact:true}).first().waitFor();
  assert.ok((await sheet.boundingBox()).width>=300);
  await page.locator('.map-labels .selected-place[aria-current="true"]').filter({hasText:name}).first().waitFor();
};
try {
  await page.goto(base.href,{waitUntil:"domcontentloaded"});
  await page.locator(".register-sheet .home-save:enabled").waitFor();
  const original=await draft.innerText();
  const clinic=page.locator(".map-labels .clinic strong,.map-labels .pharmacy strong").first();
  await clinic.waitFor();
  const name=await clinic.textContent();
  await tap(clinic);
  await detail(name);
  assert.doesNotMatch(await sheet.innerText(),/우리집에서 직선/);
  await shot("clinic");
  await close();
  assert.equal(await draft.innerText(),original);
  const same=page.locator(".map-labels .time-label").filter({hasText:name}).first();
  await tap(same.locator("small"));
  await detail(name);
  await close();
  const civic=page.locator(".map-labels .home-clay-marker.life span").first();
  const school=await civic.textContent();
  await tap(civic);
  await detail(school);
  await shot("school");
  await close();
  const sign=page.locator(".map-labels button.map-sign.civic").first();
  const signName=await sign.getAttribute("data-name");
  await sign.focus();
  await page.waitForTimeout(180);
  await page.keyboard.press("Enter");
  const site=page.locator(".site-panel");
  await site.getByRole("heading",{name:signName,exact:true}).first().waitFor();
  await shot("site");
  await close();
  assert.equal(await draft.innerText(),original);
  const box=await same.boundingBox();
  const x=box.x+box.width/2,y=box.y+box.height/2;
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(x-90,y+20,{steps:6});await page.mouse.up();
  await page.waitForTimeout(300);
  assert.equal(await sheet.count(),0,"panning from a label must not select it");
  assert.equal(await page.evaluate(()=>localStorage.getItem("osan-home")),null);
  assert.deepEqual(sent,[]);
  console.log("name, hours, civic, keyboard, drag and draft privacy",name,school,signName);

  await page.goto(base.href+"#site-osan-station",{waitUntil:"domcontentloaded"});
  await site.getByRole("heading",{name:"오산역",exact:true}).waitFor();
  const other=page.locator(".map-labels .clinic strong,.map-labels .pharmacy strong");
  await other.first().waitFor();
  const index=await other.evaluateAll(nodes=>nodes.findIndex(el=>{
    const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
  }));
  assert.ok(index>=0,"a place above or beside the station sheet");
  const otherName=await other.nth(index).textContent();
  await tap(other.nth(index));
  await detail(otherName);
  await tap(sheet.locator(".sheet-back"));
  await site.getByRole("heading",{name:"오산역",exact:true}).waitFor();
  assert.deepEqual(sent,[]);
  console.log("public site, nearby place and return",otherName);
  await page.goto(new URL("/map",base).href,{waitUntil:"domcontentloaded"});
  const dong=page.locator(".map-labels button[data-dong]").first();
  await dong.waitFor();
  const district=await dong.textContent();
  await tap(dong);
  await page.locator(".map-detail").getByRole("heading",{name:district,exact:true}).waitFor();
  assert.match(await page.locator(".map-detail").innerText(),/세대/);
  assert.deepEqual(errors,[]);
  console.log("district",district,touch?"WebKit":"Chromium");
} catch(e) {
  await shot("failure");
  console.log(errors,(await page.locator(".home-sheet h2,.map-detail h2").allTextContents()).slice(0,4));
  throw e;
} finally {await browser.close()}
