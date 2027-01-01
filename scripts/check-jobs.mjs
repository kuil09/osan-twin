// node scripts/check-jobs.mjs http://localhost:3486 [--webkit]
import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {chromium,webkit} from "playwright-core";
const base=new URL(process.argv[2] || "http://localhost:3486");
assert.ok(["localhost","127.0.0.1"].includes(base.hostname) || base.origin==="https://osan-twin.vercel.app");
const mobile=process.argv.includes("--webkit");
const browser=mobile?await webkit.launch():await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const out=process.env.SHOT_DIR;
if(out) await mkdir(out,{recursive:true});
const page=await browser.newPage({viewport:{width:mobile?390:1280,height:844},hasTouch:true,reducedMotion:"reduce",
  locale:"ko-KR",timezoneId:"America/Los_Angeles",serviceWorkers:"block"});
const errors=[],requests=[];
page.on("pageerror",e=>errors.push(e.message));
page.on("request",r=>{
  const url=new URL(r.url());
  if(["/api/jobs","/api/nearby"].includes(url.pathname))requests.push(url.pathname+url.search);
});
page.setDefaultTimeout(16000);
const click=async loc=>mobile?loc.tap():loc.click();
const panel=page.getByRole("region",{name:"오산 일자리",exact:true});
const row=id=>panel.locator('[data-job="'+id+'"]');
async function shot(name){
  if(out)await page.screenshot({path:out+"/"+name+".png",animations:"disabled"});
  assert.deepEqual(await page.locator(".register-actions,.jobs-sheet,[data-job],.jobs-entry").evaluateAll(nodes=>nodes.filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.tagName)),[]);
}
try {
  await page.clock.setFixedTime(new Date("2027-01-01T20:00:00+09:00"));
  await page.goto(base.href,{waitUntil:"domcontentloaded"});
  await page.locator(".home-save:enabled").waitFor();
  await shot("registration");
  assert.deepEqual(requests,[]);
  const settled=page.waitForResponse(r=>r.url()===base.origin+"/api/jobs");
  await click(page.locator(".jobs-open"));
  await panel.waitFor();
  assert.equal(new URL(page.url()).hash,"#jobs");
  const res=await settled;
  assert.equal(res.status(),200);
  const body=await res.json();
  assert.equal(typeof body.partial,"boolean");
  assert.ok(Array.isArray(body.items));
  assert.doesNotMatch(JSON.stringify(body),/합격자|합격 발표|입찰|최종 합격|e-mail|"lat"|"lon"/);
  console.log("public jobs feed",body.items.length,"partial",body.partial);
  await row("osan-u-99").waitFor();
  await shot("list");
  assert.equal(await panel.locator('a[href*="work24.go.kr"]:not([href="https://www.work24.go.kr/"])').count(),0);
  assert.equal(await panel.locator('a[href*="srchLegalCd=4137"]').count(),1);
  await click(panel.getByRole("button",{name:/^공공/}));
  assert.equal(await row("osan-u-99").count(),0);
  await click(row("city-53694").locator("summary"));
  await row("city-53694").getByRole("link",{name:/잡아바 신청/}).waitFor();
  assert.match(await row("city-53694").innerText(),/1월 4일 18:00/);
  assert.match(await row("city-53694").getByRole("link",{name:/잡아바 신청/}).getAttribute("href"),/bsnsSeq=6128$/);
  await shot("online");
  await click(panel.getByRole("button",{name:/접수 예정/}));
  await click(row("city-53770").locator("summary"));
  assert.match(await row("city-53770").innerText(),/2번 창구/);
  assert.equal(await row("city-53770").getByRole("link",{name:/잡아바 신청/}).count(),0);
  await shot("visit");
  await click(panel.getByRole("link",{name:/오산일자리센터/}));
  await page.locator(".site-panel").getByRole("heading",{name:"오산고용복지플러스센터"}).waitFor();
  await page.locator(".site-panel details[open]").filter({hasText:"오산일자리센터"}).getByRole("link",{name:/031-8024-9860/}).waitFor();
  await shot("centre");
  await click(page.locator(".site-panel .sheet-back"));
  await panel.waitFor();
  assert.equal(await panel.getByRole("button",{name:/접수 예정/}).getAttribute("aria-pressed"),"true");
  assert.equal(await row("city-53770").getAttribute("open"),"");
  assert.equal(await row("city-53694").count(),0);
  assert.deepEqual(requests,["/api/jobs"]);
  assert.equal(await page.evaluate(()=>localStorage.getItem("osan-home")),null);
  await click(page.locator(".jobs-sheet .sheet-close"));
  await page.locator(".jobs-open").waitFor();
  await page.goto(base.origin+"/#jobs",{waitUntil:"domcontentloaded"});
  await panel.waitFor();
  await shot("deep-link");
  await page.evaluate(()=>localStorage.setItem("osan-home",JSON.stringify({
    name:"우리집",lat:37.159429,lon:127.076737,dong:"중앙동",address:"경기도 오산시"
  })));
  await page.route("**/api/jobs",r=>r.fulfill({status:503,json:{}}));
  await page.goto(base.origin+"/?jobs-test",{waitUntil:"domcontentloaded"});
  await click(page.getByRole("button",{name:"모집·지원",exact:true}));
  await click(page.locator("button.jobs-entry"));
  await panel.getByRole("button",{name:"다시 시도"}).waitFor();
  await row("city-53694").waitFor();
  await shot("fallback");
  await click(page.locator(".jobs-sheet .sheet-back"));
  await page.locator("button.jobs-entry").waitFor();
  await page.unroute("**/api/jobs");
  await page.route("**/api/jobs",r=>r.fulfill({status:200,json:{partial:false,checkedAt:"2027-03-01T00:00:00Z",items:[]}}));
  await page.clock.setFixedTime(new Date("2027-03-01T12:00:00+09:00"));
  await click(page.locator("button.jobs-entry"));
  await panel.getByText(/지금 안내할 수 있는/).waitFor();
  assert.equal(await panel.locator("[data-job]").count(),0);
  assert.equal(await panel.getByRole("button",{name:"다시 시도"}).count(),0);
  assert.deepEqual(errors,[]);
  console.log("KST deadlines, pre-registration privacy, filters, routes, disclosure, unavailable and empty states OK");
} catch(e){
  console.log((await page.locator("body").innerText()).slice(-380));
  if(out)await page.screenshot({path:out+"/error.png"});
  throw e;
} finally {await browser.close()}
