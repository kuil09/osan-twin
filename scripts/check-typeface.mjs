// node scripts/check-typeface.mjs http://localhost:3000 [--live-font] [--webkit]
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright-core";
const origin = new URL(process.argv[2] ?? "http://localhost:3000").origin;
assert.ok(origin==="https://osan-twin.vercel.app" || ["localhost","127.0.0.1","[::1]"].includes(new URL(origin).hostname));
const isWebkit=process.argv.includes("--webkit");
const cdn="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/";
const css=cdn+"dist/web/variable/pretendardvariable-dynamic-subset.css";
const browser=isWebkit ? await webkit.launch() : await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const modes=process.argv.includes("--live-font") ? ["live","delayed-fonts","delayed-css","offline"] : ["delayed-css","offline"];
try {
  for (const mode of modes) {
    const page=await browser.newPage({viewport:{width:320,height:568},hasTouch:true,isMobile:true,
      serviceWorkers:"block",locale:"ko-KR",timezoneId:"Asia/Seoul",reducedMotion:"reduce"});
    page.setDefaultTimeout(15000);
    const errors=[],files=[];
    let release;
    const gate=new Promise(resolve=>{release=resolve;});
    let received;
    const first=new Promise(resolve=>{received=resolve;});
    let requested=0;
    page.on("pageerror",error=>errors.push(error.name));
    await page.route("**/*",async route=>{
      const r=route.request(),url=new URL(r.url());
      if (url.href===css) {
        requested++;
        if (r.headers().referer) errors.push("stylesheet referrer");
        if (mode==="delayed-css") { received(); await gate; }
        if (mode==="delayed-css" || mode==="offline") return route.abort();
        return route.continue();
      }
      if (url.href.startsWith(cdn) && url.pathname.endsWith(".woff2")) {
        files.push(url.pathname.split("/").at(-1));
        if (mode==="delayed-fonts") {received();await gate;return route.abort();}
        return route.continue();
      }
      if (url.origin!==origin || r.method()!=="GET") {errors.push("unexpected request: "+url.hostname);return route.abort();}
      if (url.pathname.startsWith("/api/") && !url.pathname.startsWith("/api/data/"))
        return route.fulfill({status:503,json:{error:"offline"}});
      return route.continue();
    });
    try {
      const response=await page.goto(origin+"/#site-osan-city-hall",{waitUntil:"domcontentloaded"});
      assert.equal(response.status(),200);
      assert.doesNotMatch((await response.text()).split("</head>")[0],/cdn\.jsdelivr\.net/);
      const trigger=page.getByRole("button",{name:"오산시청 공유하기",exact:true});
      await trigger.waitFor();
      await page.locator('link#osan-typeface[integrity^="sha384-"]').waitFor({state:"attached"});
      if (mode.startsWith("delayed")) {
        await Promise.race([first,page.waitForTimeout(2500)]);
        assert.ok(requested>0);
        if (mode==="delayed-fonts") assert.ok(files.length);
      }
      if (mode==="live") {
        await page.waitForFunction(()=>Array.from(document.fonts).some(f=>f.status==="loaded" && f.family.includes("Pretendard Variable")));
        await page.evaluate(()=>document.fonts.ready);
      }
      assert.equal(requested,1);
      await page.locator(".map-labels button[aria-current=true]").filter({hasText:"오산시청"}).waitFor();
      assert.ok(await page.locator(".topbar").evaluate(el=>el.scrollWidth<=el.clientWidth+1));
      // Some automation helpers wait for all web fonts before dispatching a
      // tap. Native Enter must still open the preview before releasing the CDN.
      await trigger.press("Enter");
      const dialog=page.getByRole("dialog",{name:"오산시청 공유하기"});
      await dialog.getByAltText("오산시청 안내 이미지").waitFor();
      await dialog.getByRole("button",{name:"QR 코드",exact:true}).press("Enter");
      await dialog.getByAltText("오산시청 QR 코드").waitFor();
      await page.keyboard.press("Escape");
      await dialog.waitFor({state:"detached"});
      assert.deepEqual(errors,[]);
      assert.ok(files.every(f=>/^PretendardVariable\.subset\.\d+\.woff2$/.test(f)));
      console.log(mode,"320px menu, map, share and QR OK, font ranges:",files.length);
    } finally {release(); await page.close();}
  }
} finally {await browser.close();}
