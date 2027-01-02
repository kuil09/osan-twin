// node scripts/check-benefits.mjs http://localhost:3486 [--webkit] [--require-api]
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, webkit } from "playwright-core";

const args = process.argv.slice(2);
const base = new URL(args.find(a=>!a.startsWith("--")) || "http://localhost:3486");
assert.ok(["localhost", "127.0.0.1"].includes(base.hostname) || base.origin === "https://osan-twin.vercel.app");
const out = process.env.SHOT_DIR;
if (out) await mkdir(out, { recursive: true });
const browser = args.includes("--webkit") ? await webkit.launch() :
  await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try {
  for (const width of [390,320,1280]) {
    const page=await browser.newPage({viewport:{width,height:844},locale:"ko-KR",hasTouch:width<768,
      reducedMotion:"reduce",timezoneId:"Asia/Seoul",serviceWorkers:"block"});
    page.setDefaultTimeout(21000);
    const errors=[],calls=[],external=[];
    page.on("pageerror",error=>errors.push(error.message));
    await page.route("**/*",r=>{
      const url=new URL(r.request().url());
      if(url.origin!==base.origin && url.protocol==="https:"){
        external.push(url.hostname);
        return r.abort();
      }
      if(url.pathname==="/api/benefits"){
        calls.push(url.pathname+url.search);
        if(width===320)return r.fulfill({status:503,json:{}});
        if(width===1280)return r.fulfill({json:{checkedAt:new Date().toISOString(),items:[{id:"641000000137",updated:"2026-11-03",documents:["주민등록등본"]}],partial:true}});
      }
      return r.continue();
    });
    const done=page.waitForResponse(r=>r.url()===base.origin+"/api/benefits");
    await page.goto(base.origin+"/#benefits",{waitUntil:"domcontentloaded"});
    const directory=page.getByRole("region",{name:"생활 혜택"});
    await directory.waitFor();
    const response=await done;
    if(width===390){
      assert.equal(response.status(),200);
      const payload=await response.json();
      console.log("정부24",payload.items.length,"partial",payload.partial);
      if(args.includes("--require-api")){
        assert.equal(payload.items.length,9);
        assert.equal(payload.partial,false);
      }
    }
    const shot=async name=>{
      const overflow=await directory.evaluate(e=>[e,...e.querySelectorAll("details,summary,button,dd,a")].filter(n=>n.clientWidth&&n.scrollWidth>n.clientWidth+2).map(n=>n.tagName));
      assert.deepEqual(overflow,[]);
      if(out)await page.screenshot({path:out+"/"+width+"-"+name+".png",animations:"disabled"});
    };
    await shot("list");
    for(const [scope,count] of [["오산시",7],["전국",1],["경기도",1],["전체",9]]){
      const button=directory.getByRole("button",{name:new RegExp(scope)});
      await button.click();
      assert.equal(await button.getAttribute("aria-pressed"),"true");
      assert.equal(await directory.locator("details").count(),count);
      if(scope==="경기도"){
        await directory.locator("summary").click();
        await directory.getByText(/2027년 출생아는 신청 불가/).waitFor();
        if(width===1280||width===390 && args.includes("--require-api"))await directory.getByText("주민등록등본",{exact:true}).waitFor();
        if(width===320)assert.equal(await directory.getByText("구비서류",{exact:true}).count(),0);
        await shot("detail");
      }
    }
    assert.deepEqual(calls,["/api/benefits"]);
    assert.ok(!external.some(host=>/gov\.kr|odcloud\.kr|gg\.go\.kr/.test(host)));
    assert.deepEqual(errors,[]);
    console.log(width,"혜택 지역·구비서류·출생연도 제한·요청 일괄 처리 OK");
    await page.close();
  }
}finally{await browser.close();}
