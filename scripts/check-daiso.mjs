// node scripts/check-daiso.mjs http://localhost:3486 [--webkit]
import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {chromium,webkit} from "playwright-core";

const base=new URL(process.argv[2] || "http://localhost:3486");
assert.ok(["localhost","127.0.0.1"].includes(base.hostname) || base.origin==="https://osan-twin.vercel.app");
const mobile=process.argv.includes("--webkit");
const browser=mobile?await webkit.launch():await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const out=process.env.SHOT_DIR;
if(out) await mkdir(out,{recursive:true});
const errors=[];
const page=await browser.newPage({viewport:{width:mobile?390:1280,height:844},hasTouch:true,reducedMotion:"reduce",
  locale:"ko-KR",timezoneId:"Asia/Seoul",serviceWorkers:"block"});
page.on("pageerror",e=>errors.push(e.message));
page.setDefaultTimeout(16000);
const shot=async name=>{
  if(out) await page.screenshot({path:out+"/"+name+".png",animations:"disabled"});
  assert.equal(await page.locator(".home-sheet").evaluateAll(rows=>rows.some(s=>s.scrollWidth>s.clientWidth+1)),false);
};
const tap=async loc=>mobile?loc.tap():loc.click();
const panel=page.locator(".site-panel");
const active=id=>page.locator('[data-selection="site:'+id+'"][aria-current="true"]');
const show=async(id,name)=>{
  await panel.getByRole("heading",{name,exact:true}).waitFor();
  await active(id).waitFor();
  assert.equal(new URL(page.url()).hash,"#site-"+id);
  assert.equal(await active(id).getAttribute("data-name"),name);
};
const shop=async(id,name)=>{
  await show("daiso-"+id,"다이소 "+name);
  assert.equal(await panel.locator(".branch-info details a").count(),5);
  assert.match(await panel.locator(".branch-stock").getAttribute("href"),/^https:\/\/prdm\.daisomall\.co\.kr\/.+tab=tab2$/);
  assert.equal(await panel.locator(".opening-days button").count(),10);
  assert.ok(await panel.locator('a[href^="tel:"]').count());
};
const go=async(id,name)=>{
  const menu=panel.locator(".branch-info details");
  if(!await menu.evaluate(el=>el.open))await tap(menu.locator("summary"));
  await tap(menu.locator('a[href="#site-daiso-'+id+'"]'));
  await shop(id,name);
};
try {
  await page.clock.setFixedTime(new Date("2027-01-01T12:00:00+09:00"));
  await page.goto(base.href+"#site-daiso-wondong",{waitUntil:"domcontentloaded"});
  await shop("wondong","오산원동점");
  assert.match(await panel.innerText(),/1~3층/);
  assert.match(await panel.innerText(),/평소 10:00–22:00/);
  assert.equal(await panel.locator(".opening-state").count(),0);
  assert.equal(await panel.locator(".branch-info li").count(),6);
  await shot("holiday");
  await tap(panel.locator(".opening-days button").nth(1));
  assert.doesNotMatch(await panel.locator(".opening-plan").innerText(),/평소/);
  await page.clock.setFixedTime(new Date("2027-01-05T12:00:00+09:00"));
  for (const [id,name] of [["gwol","궐동점"],["sema","세마대사거리점"],["osan","오산점"],["nongmin","오산농민마트점"],["homeplus","홈플러스오산점"]]) {
    await go(id,name);
    assert.match(await active("daiso-"+id).innerText(),/영업 22:00까지/);
    assert.ok((await panel.locator(".opening-plan").innerText()).includes((id==="gwol"?"09:30":id==="nongmin"?"09:00":"10:00")+"–22:00"));
    await shot(id);
  }
  await tap(panel.locator(".opening-days button").nth(8));
  assert.match(await panel.locator(".opening-plan").innerText(),/정기휴무 예정/);
  await tap(panel.locator(".sheet-back"));
  await shop("nongmin","오산농민마트점");
  assert.ok(await panel.locator(".branch-info details").evaluate(el=>el.open));
  assert.equal(await page.evaluate(()=>localStorage.getItem("osan-home")),null);
  await shot("branches");

  await page.evaluate(()=>localStorage.setItem("osan-home",JSON.stringify({name:"우리집",lat:37.16968,lon:127.061,address:"경기도 오산시 청학로 238",dong:"신장1동"})));
  await page.goto(base.href+"?shared-store",{waitUntil:"domcontentloaded"});
  const pair=page.locator(".map-sign.shared-shop");
  await pair.nth(1).waitFor();
  const host=pair.filter({hasText:"홈플러스"}),child=pair.filter({hasText:"다이소"});
  // The map refreshes labels on animation frames. Measure the same frame.
  const [a,b]=await pair.evaluateAll(nodes=>nodes.map(n=>n.getBoundingClientRect().toJSON()));
  assert.ok(a && b && a.x+a.width<b.x);
  await shot("shared");
  await tap(child);
  await shop("homeplus","홈플러스오산점");
  await tap(panel.locator(".pin-button"));
  await panel.locator('.pin-button[aria-pressed="true"]').waitFor();
  await tap(panel.locator(".sheet-close"));
  await host.waitFor();
  await tap(host);
  await show("homeplus-osan","홈플러스 오산점");
  await tap(panel.locator(".branch-tenant"));
  await shop("homeplus","홈플러스오산점");
  await tap(panel.locator(".sheet-close"));
  await tap(page.locator(".saved-shortcut"));
  await tap(page.locator('[data-place="site:daiso-homeplus"] .pin-open'));
  await shop("homeplus","홈플러스오산점");
  assert.deepEqual(errors,[]);
  console.log("six destinations, directory, shared roof, KST opening hours, holidays and saved tenant OK");
} catch(e){
  console.log((await page.locator("body").innerText()).slice(-380));
  if(out)await page.screenshot({path:out+"/error.png"});
  throw e;
} finally {await browser.close()}
