// node scripts/check-camera-dialog.mjs 3386
// Local only. The official page and every API are replaced with offline fixtures.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright-core";

const port=Number(process.argv[2] || 3000);
assert.ok(Number.isInteger(port) && port>0 && port<65536);
const base="http://localhost:"+port;
const official="https://gits.gg.go.kr/web/trafficInfo/webMapInfo.do?opt=3";
const out=process.env.SHOT_DIR;
if (out) await mkdir(out,{recursive:true});
// Align browser and viewport DPR for out-of-process frames in headless Chrome.
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader","--force-device-scale-factor=2"]});
try {
  for (const width of [320,390,1280]) {
    const touch=width<820;
    const page=await browser.newPage({viewport:{width,height:width===320?640:844},isMobile:touch,
      hasTouch:touch,deviceScaleFactor:2,reducedMotion:"reduce",serviceWorkers:"block"});
    page.setDefaultTimeout(9000);
    const errors=[],requests=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.addInitScript(()=>{
      localStorage.setItem("osan-home",JSON.stringify({lat:37.14331667,lon:127.07816389,name:"오산IC",address:"경기대로",dong:"대원1동"}));
    });
    await page.route("**/*",r=>{
      const u=new URL(r.request().url());
      if (u.origin!==base) {
        if (u.hostname==="gits.gg.go.kr") requests.push(u.href);
        if (u.href===official) return r.fulfill({contentType:"text/html",body:'<button>Search</button>'});
        return r.abort();
      }
      if (u.pathname.startsWith("/api/")) return r.fulfill({status:503,json:{}});
      return r.continue();
    });
    await page.goto(base,{waitUntil:"domcontentloaded"});
    const click=el=>touch?el.tap():el.click();
    await click(page.locator(".traffic-controls button").last());
    const dialog=page.getByRole("dialog",{name:"경기도교통정보센터 CCTV"});
    const open=page.getByRole("button",{name:"이 화면에서 CCTV 보기",exact:true});
    const sheet=page.locator(".traffic-view");
    const frame=page.frameLocator(".camera-dialog iframe");
    const locations=page.locator(".camera-list button");
    const save=async stage=>{
      if (out) await page.screenshot({path:out+"/camera-"+width+"-"+stage+".png"});
    };
    const show=async (keyword,detail)=>{
      const before=requests.length;
      await click(open);
      await dialog.waitFor();
      await frame.getByText("Search").waitFor();
      assert.deepEqual(requests.slice(before),[official]);
      assert.equal(await dialog.locator("b").innerText(),keyword);
      assert.match(await dialog.locator("header small").innerText(),detail);
      assert.match(await dialog.locator("header span").innerText(),/검색 후 .*선택/);
      assert.ok(await dialog.evaluate(el=>el.querySelector("header").getBoundingClientRect().bottom
        <=el.querySelector("iframe").getBoundingClientRect().top + 1));
      assert.equal(await dialog.locator("a").getAttribute("href"),official);
      assert.equal(await dialog.locator("iframe").getAttribute("sandbox"),"allow-forms allow-scripts allow-same-origin");
      assert.equal(await dialog.locator("iframe").getAttribute("referrerpolicy"),"no-referrer");
      assert.deepEqual(await dialog.evaluate(el=>[el,...el.querySelectorAll("header, header div, .camera-viewport")]
        .filter(child=>child.scrollWidth>child.clientWidth+1).map(child=>child.outerHTML.slice(0,55))),[]);
      assert.ok(await dialog.evaluate(el=>el.matches(":modal") && el.contains(document.activeElement)));
    };
    const closed=async()=>{
      await page.locator(".camera-dialog").waitFor({state:"detached"});
      await page.waitForFunction(()=>!history.state?.osanCameraViewer);
      await sheet.waitFor();
      assert.equal(await page.locator(".traffic-view iframe").count(),0);
      assert.ok(await open.evaluate(el=>el===document.activeElement));
    };
    await open.waitFor();
    assert.deepEqual(requests,[]);
    await show("오산",/전체 지점 검색/);
    await save("search");
    await click(dialog.getByRole("button",{name:"닫기"}));
    await closed();
    await click(locations.filter({hasText:"대원2동"}).filter({has:page.locator("b",{hasText:/^오산$/})}));
    await page.locator(".camera-choice small").filter({hasText:"한국도로공사"}).waitFor();
    await show("오산",/대원2동.*한국도로공사/);
    await click(dialog.getByRole("button",{name:"닫기"}));
    await closed();
    await click(locations.first());
    await page.locator(".camera-choice b").filter({hasText:"오산IC"}).waitFor();
    await save("point");
    await show("오산IC",/대원1동.*경기도교통정보센터.*북오산IC와 구분/);
    // The parent cannot receive keystrokes from the provider's origin.
    // Exercise Escape from the dialog controls, then Back inside the frame.
    await dialog.getByRole("button",{name:"닫기"}).focus();
    await page.keyboard.press("Escape");
    await closed();
    await show("오산IC",/대원1동.*경기도교통정보센터.*북오산IC와 구분/);
    await click(frame.getByText("Search"));
    await page.goBack();
    await closed();
    await page.goForward();
    await page.waitForFunction(()=>!history.state?.osanCameraViewer);
    assert.equal(await page.locator(".camera-dialog").count(),0);
    await show("오산IC",/대원1동.*경기도교통정보센터.*북오산IC와 구분/);
    await page.evaluate(()=>{
      Object.defineProperty(document,"hidden",{value:true,configurable:true});
      document.dispatchEvent(new Event("visibilitychange"));
      window.dispatchEvent(new PageTransitionEvent("pagehide",{persisted:true}));
      delete document.hidden;
      window.dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}));
    });
    await closed();
    await click(locations.last());
    const last=await locations.last().locator("b").innerText();
    await page.locator(".camera-choice b").filter({hasText:last}).waitFor();
    await show(last,/신장2동.*경기고속도로.*오산IC와 구분/);
    await click(dialog.getByRole("button",{name:"닫기"}));
    await closed();
    await page.goBack();
    await sheet.waitFor({state:"hidden"});

    // A forward traversal to a closed viewer must not leave a phantom
    // viewer entry that prevents the next point from updating its URL.
    const south = base+"/#cctv/osan-ic";
    const north = base+"/#cctv/north-osan-ic";
    const expectPoint = async (name,url)=>{
      await sheet.locator(".camera-choice").getByText(name,{exact:true}).waitFor();
      assert.equal(await sheet.locator('.camera-list button[aria-pressed="true"] b').innerText(),name);
      assert.equal(page.url(),url);
      assert.equal(await page.locator(".camera-dialog").count(),0);
    };
    await page.goto(south,{waitUntil:"domcontentloaded"});
    await expectPoint("오산IC",south);
    await show("오산IC",/대원1동.*북오산IC와 구분/);
    const afterOpen=requests.length;
    await page.goBack();
    await closed();
    await page.goForward();
    await page.waitForFunction(()=>!history.state?.osanCameraViewer);
    await expectPoint("오산IC",south);
    await click(page.locator(".camera-list").getByText("북오산IC",{exact:true}));
    await expectPoint("북오산IC",north);
    await page.goBack();
    await sheet.waitFor({state:"hidden"});
    assert.equal(page.url(),base+"/");
    await page.goForward();
    await expectPoint("북오산IC",north);
    await page.reload({waitUntil:"domcontentloaded"});
    await expectPoint("북오산IC",north);
    await page.goBack();
    await sheet.waitFor({state:"hidden"});
    assert.equal(page.url(),base+"/");
    assert.equal(requests.length,afterOpen,"history and point selection must not reopen the player");
    assert.deepEqual(errors,[]);
    console.log(width,"공식 화면 7회 명시적 열기·닫기, Escape, 뒤로/앞으로, 숨김·복귀, 북오산IC 주소·새로고침 통과");
    await page.close();
  }
} finally {await browser.close();}
