// node scripts/check-waste-ui.mjs http://localhost:3000
// Exercise the full home sheet with city hall as a public fixture.
import { chromium } from "playwright-core";
import assert from "node:assert/strict";

const base = new URL(process.argv[2] || "http://localhost:3000").origin;
const browser = await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const address = {name:"오산시청",lat:37.1498,lon:127.0772,dong:"중앙동",address:"경기도 오산시 성호대로 141 (오산동)"};
try {
  for (const [width,timezoneId] of [[320,"America/Los_Angeles"],[390,"Asia/Seoul"]]) {
    const page = await browser.newPage({viewport:{width,height:720},timezoneId,reducedMotion:"reduce",serviceWorkers:"block"});
    page.setDefaultTimeout(15000);
    const errors = [];
    page.on("pageerror",error=>errors.push(error.message));
    const nearby = await page.request.post(base+"/api/nearby",{form:{lat:String(address.lat),lon:String(address.lon)}});
    assert.ok(nearby.ok(), "public fixture");
    await page.route("**/*", route=>{
      const u = new URL(route.request().url());
      if (u.origin!==base) return route.abort();
      if (u.pathname==="/api/nearby") return route.fulfill({response:nearby});
      if (u.pathname.startsWith("/api/")&&!u.pathname.startsWith("/api/data/")) return route.fulfill({status:503,json:{}});
      return route.continue();
    });
    await page.addInitScript(data=>localStorage.setItem("osan-home",JSON.stringify(data)), address);
    const kst = time=>new Date("2027-01-"+time+"+09:00");
    await page.clock.setFixedTime(kst("08T19:59:59"));
    await page.goto(base,{waitUntil:"domcontentloaded"});
    await page.getByRole("button",{name:"지금 주변",exact:true}).click();
    const sheet = page.locator(".detail-sheet");
    await sheet.getByText("생활쓰레기와 재활용").click();
    const state = sheet.getByRole("status").filter({hasText:/문전 배출|평소 배출/});
    async function expectHours(prefix,range) {
      await state.filter({hasText:prefix}).filter({hasText:range}).waitFor();
      assert.ok(await sheet.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    }
    await expectHours("다음 문전 배출","오늘 20:00 ~ 내일 05:00");
    await page.clock.setFixedTime(kst("08T20:00:00"));
    // The one-second real timer installed by the component is still running.
    await expectHours("지금은 문전 배출 시간","오늘 20:00 ~ 내일 05:00");
    await page.clock.setFixedTime(kst("09T00:00:00"));
    await page.evaluate(()=>window.dispatchEvent(new Event("pageshow")));
    await expectHours("지금은 문전 배출 시간","오늘 새벽 05:00까지");
    await page.clock.setFixedTime(kst("09T05:00:00"));
    await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
    await expectHours("다음 문전 배출","내일 일요일 20:00 ~ 월요일 05:00");
    assert.deepEqual(errors,[]);
    await page.close();
    console.log(width,timezoneId,"금요일 20시 → 토요일 0시 → 05시 문전 배출 안내 OK");
  }
} finally { await browser.close(); }
