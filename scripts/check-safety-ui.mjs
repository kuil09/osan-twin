// First origin uses the disabled configuration. The optional second origin
// is a local server with OSAN_SAFETY_RELAY_ENABLED and a dummy relay.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
const off=new URL(process.argv[2]||"http://localhost:3000").origin;
const on=process.argv[3] && new URL(process.argv[3]).origin;
if(on)assert.ok(["localhost","127.0.0.1"].includes(new URL(on).hostname) && on!==off);
const out=process.env.SHOT_DIR;
if(out)await mkdir(out,{recursive:true});
const url="https://www.safekorea.go.kr/safekorea-kor/ctim/cmsg/calamitySms.do?menuSn=34&firstYn=Y";
const kst=ms=>new Date(ms+32400000).toISOString().slice(0,19)+"+09:00";
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try {
  const ctx=await browser.newContext();
  const calendar=await (await ctx.request.get(off+"/api/calendar")).json();
  const reply=await ctx.request.get(off+"/api/safety");
  assert.equal(reply.status(),503);
  assert.equal((await reply.json()).unavailable,true);
  await ctx.close();
  for(const base of [off,on].filter(Boolean))for(const width of [320,390,1280]){
    const page=await browser.newPage({reducedMotion:"reduce",serviceWorkers:"block",timezoneId:"America/Los_Angeles",
      viewport:{width,height:width===320?568:850},isMobile:width<800,hasTouch:width<800});
    const errors=[],calls=[],other=[];
    let mode="normal",release;
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(10000);
    const snap=async name=>{if(out)await page.screenshot({path:out+"/"+width+"-"+name+".png"})};
    const box=page.locator(".safety-links"),summary=box.locator(":scope > summary"),rows=box.locator("article");
    const official=box.getByRole("link",{name:/국민안전24/});
    const fit=async()=>assert.ok(await box.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    try {
      await page.route("**/*",async r=>{
        const u=new URL(r.request().url());
        if(u.origin!==base) {
          other.push(u.hostname);
          return r.abort();
        }
        if(!u.pathname.startsWith("/api/")||u.pathname.startsWith("/api/data/"))return r.continue();
        if(u.pathname==="/api/calendar")return r.fulfill({json:calendar});
        if(u.pathname!=="/api/safety")return r.fulfill({status:503,json:{}});
        calls.push([u.search,r.request().headers().referer,r.request().headers().cookie]);
        if(mode==="slow")await new Promise(resolve=>{release=resolve});
        if(mode==="error")return r.fulfill({status:429,json:{error:"test"}});
        const at=Date.now();
        const messages=mode==="empty"?[]:[0,1,2,3,4].map((id)=>({
          id:String(id),region:"경기도 오산시, 경기도 평택시",level:"안전안내",category:"기타",
          message:"  모의 "+id+"\n<img src=test> <보기>  ",
          createdAt:kst(at-(id===0?86_397_000:id*60_000)),
        }));
        return r.fulfill({json:{messages,url,unavailable:false,partial:true,source:"행정안전부 긴급재난문자",
          fetchedAt:new Date(at-(mode==="stale"?361000:0)).toISOString()}}).catch(()=>{});
      });
      await page.goto(base+"/#calendar/notices",{waitUntil:"domcontentloaded"});
      await summary.waitFor();
      assert.deepEqual(calls,[]);
      await summary.click();
      await official.waitFor();
      assert.equal(await official.getAttribute("href"),url);
      assert.equal(await box.locator('a[href*="safemap.go.kr"]').count(),1);
      await fit();
      if(base===off){
        assert.equal(await rows.count(),0);
        await snap("disabled");
        await summary.click();
        assert.deepEqual(calls,[]);
      }else{
        await rows.first().waitFor();
        assert.equal(await rows.count(),5);
        assert.equal(await rows.locator("img").count(),0);
        assert.match(await rows.first().textContent(),/  모의 1\n<img src=test> <보기>  /);
        assert.match(await box.innerText(),/생성/);
        assert.match(await box.innerText(),/조회/);
        await fit();
        await summary.evaluate(el=>el.scrollIntoView({block:"start"}));
        await snap("messages");
        await page.waitForFunction(()=>document.querySelectorAll(".safety-links article").length===4);
        assert.equal(calls.length,1);
        await page.evaluate(()=>window.dispatchEvent(new Event("pagehide")));
        await rows.first().waitFor({state:"detached"});
        mode="empty";
        await page.evaluate(()=>window.dispatchEvent(new Event("pageshow")));
        await box.getByText(/이번 조회 범위/).waitFor();
        assert.doesNotMatch(await box.innerText(),/현재 안전|재난이 없|발송된 문자가 없/);
        await summary.click();
        for(const kind of ["stale","error"]){
          mode=kind;
          await summary.click();
          await box.getByText(/최신 문자를 불러오지/).waitFor();
          await official.waitFor();
          await fit();
          assert.equal(await rows.count(),0);
          await summary.click();
        }
        mode="slow";
        const started=page.waitForRequest(r=>r.url()===on+"/api/safety");
        await summary.click();
        await started;
        await box.getByText(/불러오고/).waitFor();
        const aborted=page.waitForEvent("requestfailed",r=>r.url()===on+"/api/safety");
        await summary.click();
        await aborted;
        release?.();
        assert.equal(calls.length,5);
        assert.ok(calls.every(([q,referer,cookie])=>!q&&!referer&&!cookie));
      }
      assert.ok(!other.some(host=>/safetydata|safekorea|relay\.invalid/.test(host)));
      assert.deepEqual(errors,[]);
      console.log(width,base===off?"공식 경로만, 비활성 및 집 미등록":"모의 원문, 표시 기한·복귀, 빈 결과·오류·접을 때 중단","OK");
    } catch(e) {
      release?.();
      await snap("failed");
      throw e;
    } finally {await page.close()}
  }
} finally {await browser.close()}
