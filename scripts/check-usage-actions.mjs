// node --experimental-strip-types scripts/check-usage-actions.mjs http://localhost:3000 [--webkit] [--require-navi]
// Synthetic home only. Intercept statistics, all live APIs and external navigation.
import assert from "node:assert/strict";
import {chromium,webkit} from "playwright-core";
import {isUsageEvent,parseUsageBatch,usageConsent,usageDetailConsent} from "../src/lib/usage.ts";

const origin=new URL(process.argv[2] ?? "http://localhost:3000").origin;
assert.ok(["127.0.0.1","localhost","[::1]"].includes(new URL(origin).hostname),"Local server only");
const executablePath=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH;
const browser=process.argv.includes("--webkit") ? await webkit.launch() :
  await chromium.launch({...executablePath ? {executablePath} : {channel:"chrome"},args:["--enable-unsafe-swiftshader"]});
const errors=[],batches=[];
try {
  const page=await browser.newPage({viewport:{width:390,height:844},hasTouch:true,serviceWorkers:"block",
    userAgent:"Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 Version/18.4 Mobile/15E148 Safari/604.1",
    acceptDownloads:true,locale:"ko-KR",timezoneId:"Asia/Seoul"});
  page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(16000);
  await page.context().route("**/*",route=>{
    const req=route.request(), url=new URL(req.url());
    if(url.origin!==origin)return route.abort();
    if(url.pathname==="/api/usage"){
      batches.push({method:req.method(),query:url.search,headers:req.headers(),body:req.postData()});
      return route.fulfill({status:204});
    }
    if(req.method()!=="GET")return route.abort();
    if(url.pathname.startsWith("/api/")&&!url.pathname.startsWith("/api/data/"))return route.fulfill({status:503,json:{}});
    return route.continue();
  });
  await page.addInitScript(()=>{
    localStorage.setItem("osan-home",JSON.stringify({name:"private-test",address:"not-for-statistics",lat:37.138489,lon:127.085036}));
    localStorage.setItem("osan:statistics:v1","yes");
    window.pendingUsage=[];
    const send=window.fetch.bind(window);
    window.fetch=(input,init)=>{
      const response=send(input,init);
      if(new URL(input instanceof Request ? input.url : input,location.href).pathname==="/api/usage")window.pendingUsage.push(response);
      return response;
    };
    Object.defineProperties(navigator,{
      clipboard:{value:{writeText:async()=>{if(window.failCopy)throw new DOMException("Blocked","NotAllowedError");}}},
      canShare:{value:()=>true},
      share:{value:async()=>{
        if(window.shareResult==="pending")return new Promise(resolve=>{window.finishShare=resolve;});
        if(window.shareResult)throw new DOMException("No share",window.shareResult);
      }},
    });
    // Run the application's delegated click first, then stop the browser from leaving.
    window.addEventListener("click",e=>{
      if(e.target instanceof Element && e.target.closest("dialog a[href]:not([download])"))e.preventDefault();
    });
  });
  const modal=page.locator("dialog[open]");
  const button=name=>modal.getByRole("button",{name,exact:true});
  const openShare=async()=>{
    await page.getByRole("button",{name:"오산시청 공유하기",exact:true}).click();
    await button("링크 복사").waitFor();
  };
  const openRoute=async()=>{
    await page.locator("a[data-directions]").first().click();
    await button("주소 복사").waitFor();
  };
  const close=async()=>{
    await button("닫기").click();
    await modal.waitFor({state:"detached"});
    await page.waitForFunction(()=>!history.state?.osanPageViewer);
  };
  const flush=async(shareOpen,shareUsed,routeOpen,routeGo)=>{
    await page.evaluate(async()=>{
      window.dispatchEvent(new Event("pagehide"));
      await Promise.all(window.pendingUsage.splice(0));
    });
    const totals={share_open:0,share_used:0,route_open:0,route_go:0};
    for(const {method,query,headers,body} of batches){
      assert.equal(method,"POST");
      assert.equal(query,"");
      assert.match(headers["content-type"],/^text\/plain(?:;|$)/);
      assert.equal(headers.referer,undefined);
      assert.equal(headers.cookie,undefined);
      if(headers["x-osan-consent"]===usageConsent){
        assert.ok(isUsageEvent(body));
        continue;
      }
      assert.equal(headers["x-osan-consent"],usageDetailConsent);
      const counts=parseUsageBatch(body);
      assert.ok(counts,"Expected sorted feature counts only");
      for(const [key,n] of counts)if(Object.hasOwn(totals,key))totals[key]+=n;
    }
    assert.deepEqual(totals,{share_open:shareOpen,share_used:shareUsed,route_open:routeOpen,route_go:routeGo});
  };

  await page.goto(origin+"/#site-osan-city-hall",{waitUntil:"domcontentloaded"});
  await openShare();
  await button("링크 복사").click();
  await close();
  await flush(0,0,0,0);
  assert.ok(batches.every(b=>b.headers["x-osan-consent"]===usageConsent),"No detail with basic consent alone");
  await page.evaluate(()=>{
    localStorage.setItem("osan:statistics:v2","yes");
    window.dispatchEvent(new StorageEvent("storage",{key:"osan:statistics:v2",newValue:"yes"}));
    window.shareResult="AbortError";
    window.failCopy=true;
  });
  await openShare();
  await button("링크 공유").click();
  await page.evaluate(()=>window.shareResult="NotAllowedError");
  await button("링크 공유").click();
  await button("링크 복사").click();
  await modal.getByRole("textbox").waitFor();
  await close();
  await flush(1,0,0,0);

  await page.evaluate(()=>{window.shareResult="pending";window.failCopy=false;});
  await openShare();
  await button("링크 공유").click();
  await page.waitForFunction(()=>!!window.finishShare);
  await close();
  await openShare();
  await button("링크 복사").click();
  await page.evaluate(()=>{window.finishShare();window.shareResult="";});
  await button("링크 복사").click();
  await close();
  await flush(3,2,0,0);

  await openShare();
  await button("안내 이미지 공유").click();
  await button("링크 공유").click();
  await close();
  await flush(4,3,0,0);

  await openShare();
  await button("QR 코드").click();
  const saved=page.waitForEvent("download");
  await modal.getByRole("link",{name:"QR 코드 저장"}).click();
  await (await saved).delete();
  await close();
  await flush(5,4,0,0);

  await openRoute();
  await button("주소 복사").click();
  const navi=modal.locator("button[data-navi]");
  const configured=await navi.count();
  if(process.argv.includes("--require-navi"))assert.equal(configured,1);
  if(configured){
    await page.evaluate(()=>window.Kakao={isInitialized:()=>true,Navi:{start(){throw Error("mock failure");}}});
    await navi.click();
    await modal.getByText(/연결하지 못했어요/).waitFor();
  }
  await close();
  await flush(5,4,1,0);
  await openRoute();
  await modal.getByRole("link",{name:/카카오맵/}).click();
  await modal.getByRole("link",{name:/Google 지도/}).click();
  await close();
  await flush(5,4,2,1);
  if(configured){
    await openRoute();
    await page.evaluate(()=>{window.Kakao.Navi.start=()=>{};});
    await navi.click();
    await modal.getByText(/앱이 열리지 않으면/).waitFor();
    await navi.click();
    await close();
    await flush(5,4,3,2);
  }
  // A late native promise cannot revive withdrawn consent.
  await openShare();
  await page.evaluate(()=>{window.finishShare=undefined;window.shareResult="pending";});
  await button("링크 공유").click();
  await page.waitForFunction(()=>!!window.finishShare);
  await close();
  await flush(6,4,2+configured,1+configured);
  await page.evaluate(()=>{
    const key="osan:statistics:v2";
    localStorage.removeItem(key);
    window.dispatchEvent(new StorageEvent("storage",{key,newValue:null}));
    localStorage.setItem(key,"yes");
    window.dispatchEvent(new StorageEvent("storage",{key,newValue:"yes"}));
    window.finishShare();
  });
  await flush(6,4,2+configured,1+configured);
  assert.deepEqual(errors,[]);
  console.log("Usage · consent, share cancellation / late result / copy / download, route links,",configured?"mock Navi":"Navi disabled","OK");
} finally { await browser.close(); }
