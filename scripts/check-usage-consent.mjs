// node --experimental-strip-types scripts/check-usage-consent.mjs BASE [--webkit]
// Browser-only checks. No real usage writes or real resident coordinates.
import { strict as assert } from "node:assert";
import { mkdir } from "node:fs/promises";
import { chromium, webkit } from "playwright-core";
import { parseUsageBatch, usageDetailConsent } from "../src/lib/usage.ts";

const base = new URL(process.argv[2] || "http://localhost:3000").origin;
const engine = process.argv.includes("--webkit") ? webkit : chromium;
const browser = await engine.launch(engine===chromium?{channel:"chrome",args:["--enable-unsafe-swiftshader"]}:{});
const errors=[], records=[], remotes=[];
const dir=process.env.SHOT_DIR;
try {
  if(dir)await mkdir(dir,{recursive:true});
  const context=await browser.newContext({viewport:{width:320,height:720},serviceWorkers:"block",locale:"ko-KR",
    timezoneId:"Asia/Seoul",reducedMotion:"reduce"});
  context.setDefaultTimeout(14000);
  await context.route("**/*",async r=>{
    const req=r.request(), u=new URL(req.url());
    if (u.origin!==base) {
      if(/analytics|googletagmanager|doubleclick|googlesyndication/.test(u.hostname))remotes.push(u.hostname);
      return r.abort();
    }
    if(u.pathname==="/api/usage"){
      records.push({method:req.method(),query:u.search,body:req.postData(),headers:await req.allHeaders()});
      return r.fulfill({status:204});
    }
    if(req.method()!=="GET" || (u.pathname.startsWith("/api/")&&!u.pathname.startsWith("/api/data/")))
      return r.fulfill({status:503,json:{}});
    return r.continue();
  });
  context.on("page",p=>p.on("pageerror",e=>errors.push(e.message)));
  await context.addInitScript(origin=>{
    if (window !== top || location.origin!==origin) return;
    localStorage.setItem("osan-home",JSON.stringify({name:"demo-home",lat:37.159429,lon:127.076737,address:"fixture-only"}));
    window.usageWait=[];
    const original=window.fetch.bind(window);
    window.fetch=(arg,options)=>{
      const response=original(arg,options);
      if(new URL(arg instanceof Request?arg.url:arg,location.href).pathname==="/api/usage")window.usageWait.push(response);
      return response;
    };
  },base);
  const flush=async p=>p.evaluate(async()=>{
    dispatchEvent(new Event("pagehide"));
    await Promise.allSettled(window.usageWait);
    dispatchEvent(new Event("pageshow"));
  });
  const p=await context.newPage();
  const basic=p.getByRole("checkbox",{name:/기본 이용 통계/});
  const more=p.getByRole("checkbox",{name:/방문·활용 통계/});
  await p.goto(base+"/sources#privacy",{waitUntil:"domcontentloaded"});
  await basic.waitFor();
  await p.waitForFunction(()=>Boolean(document.querySelector("#privacy [role=status]")));
  assert.equal(await basic.isChecked(),false);
  assert.equal(await more.count(),0);
  await basic.check();
  await more.waitFor();
  assert.equal(await more.isChecked(),false);
  await more.check();
  await p.getByText(/방문·활용 통계에 동의했습니다/).waitFor();
  await flush(p);
  assert.equal(records.length,0,"No retroactive view");
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  if(dir) await p.locator("#privacy").screenshot({path:dir+"/privacy-"+engine.name()+".png"});
  const tab=await context.newPage();
  await tab.goto(base+"/",{waitUntil:"domcontentloaded",referer:"https://search.naver.com/search.naver?query=fixture-only"});
  await tab.locator('.home-dock [data-section="officials"]').click();
  await tab.locator('[data-panel="officials"]').waitFor();
  await tab.locator(".saved-shortcut").click();
  await tab.locator('[data-place="site:osan-station"] .pin-open').click();
  await tab.locator(".station-times").waitFor();
  await flush(tab);
  const count=feature=>records.reduce((n,r)=>n+(parseUsageBatch(r.body).get(feature)??0),0);
  assert.equal(count("station"),1);
  assert.equal(count("pins"),1);
  assert.equal(count("officials"),1);
  assert.equal(count("day_first"),1);
  assert.equal(count("view2"),1);
  assert.equal(count("from_search"),1);
  await tab.goto(base+"/",{waitUntil:"domcontentloaded"});
  await tab.locator(".home-dock").waitFor();
  await flush(tab);
  assert.equal(count("day_first"),1);
  assert.equal(count("day_back"),0);
  assert.equal(count("view2"),2);
  for (const {method,body,headers,query} of records) {
    assert.ok(parseUsageBatch(body));
    assert.equal(method,"POST");
    assert.equal(headers["x-osan-consent"],usageDetailConsent);
    assert.equal(headers.referer,undefined);
    assert.equal(headers.cookie,undefined);
    assert.equal(query,"");
  }
  const before=records.length;
  await tab.locator('.home-dock [data-section="officials"]').click();
  await basic.uncheck();
  await tab.waitForFunction(()=>!localStorage.getItem("osan:statistics:v1") && !localStorage.getItem("osan:statistics:v2") &&
    !localStorage.getItem("osan:statistics:last-day"));
  await flush(tab);
  assert.equal(records.length,before,"withdrawal clears the other tab");
  await basic.check();
  assert.equal(await more.isChecked(),false);
  await basic.uncheck();
  assert.deepEqual(errors,[]);
  assert.deepEqual(remotes,[]);
  console.log(engine.name(),"opt-in, sources, same-day, officials, pinned station, cross-tab withdrawal OK (intercepted)");
}finally{await browser.close()}
