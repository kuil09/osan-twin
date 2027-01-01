// node scripts/check-works.mjs http://localhost:3486 [--webkit]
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
const region=name=>page.getByRole("region",{name,exact:true});
const road=region("도로 공사"), detail=region("공사 안내"), back=page.locator(".home-sheet .sheet-back").first();
const address={name:"대우푸르지오",lat:37.137443,lon:127.082288,dong:"대원2동",address:"남부대로 411-15 (원동)"};
try {
  await page.clock.setFixedTime(new Date("2027-01-01T10:00:00+09:00"));
  await page.goto(base.href,{waitUntil:"domcontentloaded"});
  await tap(page.locator(".traffic-controls button").first());
  await road.waitFor();
  assert.equal(await road.getByRole("link").count(),5);
  await shot("traffic");
  await tap(road.getByRole("link",{name:/대원지하차도/}));
  await detail.waitFor();
  assert.match(await detail.innerText(),/2029년 12월/);
  assert.equal(await page.locator(".site-panel .visit-actions").count(),0);
  const tag=page.locator('[data-selection="site:daewon-underpass"][aria-current="true"]');
  await tag.waitFor();
  assert.match(await tag.innerText(),/공사 중/);
  await shot("road");
  await tap(back);
  await road.waitFor();
  await tap(road.getByRole("link",{name:/가장교차로/}));
  await detail.waitFor();
  assert.match(await detail.innerText(),/재시공 예정/);
  assert.doesNotMatch(await detail.innerText(),/공사 중/);
  await page.locator('[data-selection="site:gajang-junction"][data-tone="planned"]').waitFor();
  await shot("bypass");
  assert.equal(await page.evaluate(()=>localStorage.getItem("osan-home")),null);

  await page.evaluate(home=>localStorage.setItem("osan-home",JSON.stringify(home)),address);
  await page.goto(base.href+"?works-test",{waitUntil:"domcontentloaded"});
  await tap(page.getByRole("button",{name:"공사·개발",exact:true}));
  await road.waitFor();
  await shot("changes");
  await tap(region("건축 현장").getByRole("link",{name:/신장2동 신청사/}));
  await detail.waitFor();
  await page.locator('[data-selection="site:sinjang2-hall-work"]').waitFor();
  assert.match(await detail.innerText(),/민원 창구/);
  await shot("hall");
  await tap(back);
  const buildings=region("시설 공사와 이용 제한");
  await tap(buildings.getByRole("button",{name:/원동초 스포츠센터/}));
  await detail.waitFor();
  assert.match(await detail.innerText(),/수영장과 체육관/);
  await shot("facility");
  await tap(back);
  await tap(buildings.getByRole("button",{name:/운천초등학교/}));
  await detail.waitFor();
  assert.match(await detail.innerText(),/1\/4 공사 예정/);
  await page.locator('.map-labels [data-tone="planned"]').filter({hasText:"운천초등학교"}).first().waitFor();
  assert.equal(await page.locator(".venue-article").filter({hasText:/공사로 학교 차량/}).count(),0);
  await shot("school");
  assert.deepEqual(errors,[]);
  console.log("road projects, bypass, building, sports centre and school",mobile?"WebKit":"Chromium");
} catch(e) {
  console.log((await page.locator("body").innerText()).slice(-450));
  if(out)await page.screenshot({path:out+"/error.png"});
  throw e;
} finally {await browser.close()}
