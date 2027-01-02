// node scripts/check-jobs.mjs http://localhost:3486 [--webkit]
import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {readFileSync} from "node:fs";
import {registerHooks,stripTypeScriptTypes} from "node:module";

// Exercise the real feed independently of the fixed KST deadlines in the UI journey.
const src=new URL("../src/",import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(!ctx.parentURL?.startsWith(src.href)||!(id.startsWith("@/")||id.startsWith(".")))return next(id,ctx);
    const url=id.startsWith("@/")?new URL(id.slice(2),src):new URL(id,ctx.parentURL);
    if(id.endsWith(".json"))return {url:url.href,importAttributes:{type:"json"},shortCircuit:true};
    return next(url.href+".ts",ctx);
  },
  load(url,ctx,next) {
    if(!url.startsWith(src.href)||!url.endsWith(".ts"))return next(url,ctx);
    return {format:"module",source:stripTypeScriptTypes(readFileSync(new URL(url),"utf8")),shortCircuit:true};
  },
});
const {currentJobs}=await import("../src/lib/jobs.ts");
async function datedFeed(){
  const {GET}=await import("../src/app/api/jobs/route.ts");
  const key=process.env.GG_OPENAPI_KEY, clock=Date.now;
  try{
    delete process.env.GG_OPENAPI_KEY;
    Date.now=()=>Date.parse("2027-01-01T20:00:00+09:00");
    return await (await GET(new Request("http://localhost/api/jobs"))).json();
  }finally{
    Date.now=clock;
    if(key!==undefined)process.env.GG_OPENAPI_KEY=key;
  }
}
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
  const feed=await page.request.get(base.origin+"/api/jobs");
  assert.equal(feed.status(),200);
  const live=await feed.json();
  assert.ok(Array.isArray(live.items));
  assert.equal(typeof live.partial,"boolean");
  assert.equal(new Set(live.items.map(x=>x.id)).size,live.items.length);
  assert.equal(currentJobs([],live.items,Date.parse(feed.headers().date)).length,live.items.length);
  for(const job of live.items.filter(x=>x.jobaba))assert.equal(new URL(job.url).origin,"https://job.gg.go.kr");
  assert.doesNotMatch(JSON.stringify(live),/합격자|합격 발표|입찰|최종 합격|e-mail|"lat"|"lon"|openapi\.gg\.go\.kr|[?&]KEY=/);
  if(process.argv.includes("--require-api")){
    assert.equal(live.jobaba.mode,"api");
    assert.equal(live.partial,false);
    assert.ok(Number.isFinite(Date.parse(live.checkedAt)));
  }
  console.log("live job feed",live.items.length,live.jobaba.mode,"partial",live.partial);
  const snapshot=await datedFeed();
  await page.route("**/api/jobs",r=>r.fulfill({json:snapshot}));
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
  console.log("dated UI fixture",body.items.length,"partial",body.partial);
  await row("osan-u-99").waitFor();
  await shot("list");
  const week=panel.getByRole("region",{name:"7일간 마감 일정"});
  const day4=week.getByRole("button",{name:"1월 4일 월요일 마감 5건"});
  assert.equal(await week.getByRole("button").count(),7);
  assert.equal(await week.getByRole("button",{name:/1월 2일/}).isDisabled(),true);
  await click(day4);
  assert.equal(await panel.locator("[data-job]").count(),5);
  assert.equal(await row("city-53694").locator("time").innerText(),"1/4 18:00");
  assert.match(await row("city-53694").innerText(),/D-3/);
  await page.waitForFunction(()=>Array.from(document.querySelectorAll("[data-job] summary img")).every(i=>i.naturalWidth>0));
  await shot("deadline");
  await click(panel.getByRole("link",{name:/오산일자리센터/}));
  await page.locator(".site-panel").getByRole("heading",{name:"오산고용복지플러스센터"}).waitFor();
  await click(page.locator(".site-panel .sheet-back"));
  await day4.waitFor();
  assert.equal(await day4.getAttribute("aria-pressed"),"true");
  await click(week.getByRole("button",{name:"날짜 해제"}));
  assert.equal(await panel.locator("[data-job]").count(),34);
  assert.equal(await panel.locator('a[href*="work24.go.kr"]:not([href="https://www.work24.go.kr/"])').count(),0);
  const source=panel.getByRole("button",{name:/잡아바 공고만 보기/});
  await click(source);
  assert.equal(await panel.locator("[data-job]").count(),22);
  assert.equal(await panel.locator('a[href*="srchLegalCd=4137"]').count(),19);
  assert.equal(await page.locator('iframe[src*="job.gg.go.kr"]').count(),0);
  await click(row("jobaba-K180012612210064").locator("summary"));
  assert.match(await row("jobaba-K180012612210064").innerText(),/월급 153만원/);
  const link=await row("jobaba-K180012612210064").getByRole("link",{name:/잡아바에서 지원 방법/}).getAttribute("href");
  assert.equal(new URL(link).searchParams.get("schTxt"),"운암대동황토방");
  assert.equal(new URL(link).origin,"https://job.gg.go.kr");
  await shot("jobaba");
  await click(panel.getByRole("button",{name:"근무지 지도"}));
  const workMap=panel.getByRole("group",{name:"도로별 근무지"});
  await workMap.waitFor();
  await click(workMap.getByRole("button",{name:/운암로 근무/}));
  assert.equal(await panel.locator("[data-job]").count(),1);
  await row("jobaba-K180012612210064").waitFor();
  await click(panel.getByRole("button",{name:"지역 해제"}));
  await click(source);
  await workMap.getByRole("button",{name:"청학로 근무 5건"}).waitFor();
  assert.equal(await workMap.getByRole("button").count(),9);
  for(const width of [320,390,1280]) {
    await page.setViewportSize({width,height:844});
    await page.waitForTimeout(130);
    assert.deepEqual(await workMap.evaluate(el=>{
      const area=el.getBoundingClientRect();
      const buttons=[...el.querySelectorAll("button span")].map(b=>b.getBoundingClientRect());
      return buttons.flatMap((b,i)=>b.left<area.left || b.right>area.right ||
        buttons.some((c,j)=>i!==j && b.left<c.right && b.right>c.left && b.top<c.bottom && b.bottom>c.top)?[i]:[]);
    }),[]);
    await shot("map-"+width);
  }
  await page.setViewportSize({width:mobile?390:1280,height:844});
  await click(workMap.getByRole("button",{name:"청학로 근무 5건"}));
  assert.equal(await panel.locator("[data-job]").count(),5);
  await click(panel.getByRole("button",{name:"지도 접기"}));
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
  await page.unroute("**/api/jobs");
  const prior={...snapshot,partial:true};
  await page.route("**/api/jobs",r=>r.fulfill({json:prior}));
  await page.goto(base.origin+"/?jobs-export#jobs",{waitUntil:"domcontentloaded"});
  await panel.getByText(/이전 공고 중 마감 전/).waitFor();
  await panel.getByText("1월 1일 기준",{exact:true}).first().waitFor();
  assert.equal(await panel.getByRole("button",{name:"다시 시도"}).count(),0);
  await shot("reviewed");
  await page.unroute("**/api/jobs");
  const mixed={...prior,checkedAt:"2027-01-01T10:15:00Z",
    jobaba:{...prior.jobaba,mode:"api",enterprise:"complete",government:"unavailable"}};
  await page.route("**/api/jobs",r=>r.fulfill({json:mixed}));
  await page.goto(base.origin+"/?jobs-partial#jobs",{waitUntil:"domcontentloaded"});
  await panel.getByText(/잡아바 공공 채용은 일부 공고/).waitFor();
  await panel.getByText("일부 19:15 조회",{exact:true}).waitFor();
  await shot("partial");
  await page.unroute("**/api/jobs");
  await page.route("**/api/jobs",r=>r.fulfill({status:503,json:{}}));
  await page.goto(base.origin+"/?jobs-test",{waitUntil:"domcontentloaded"});
  await click(page.getByRole("button",{name:"일자리·지원",exact:true}));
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
