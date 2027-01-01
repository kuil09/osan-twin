// node scripts/check-library-map.mjs http://localhost:3486
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { chromium } from "playwright-core";

const base = new URL(process.argv[2] || "http://localhost:3486");
assert.ok(["localhost","127.0.0.1"].includes(base.hostname) || base.origin==="https://osan-twin.vercel.app");
const {items}=JSON.parse(await readFile(new URL("../data/local_events.json",import.meta.url),"utf8"));
const event=items.find(i=>i.id==="ev-007");
const name="오산시 소리울도서관";
const branch={id:name,name,lat:event.lat,lon:event.lon,kind:"library",addr:event.address,open:false,
  closing_soon:false,closes_at:null,activity:{tone:"closed",text:"오늘 휴관"}};
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try {
  for(const near of [false,true]){
    const page=await browser.newPage({viewport:near?{width:390,height:844}:{width:1280,height:826},
      timezoneId:"Asia/Seoul",reducedMotion:"reduce"});
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.clock.setFixedTime(new Date("2027-01-01T13:00:00+09:00"));
    // Same camera in each case. Only change whether the branch made the nearby cut.
    await page.addInitScript(()=>localStorage.setItem("osan-home",JSON.stringify({
      name:"우리집",lat:37.13234,lon:127.07324,dong:"대원1동",address:"오산시",
    })));
    await page.route("**/api/nearby",async route=>{
      const response=await route.fetch(), data=await response.json();
      await route.fulfill({response,json:{...data,places:near?[branch]:[],open_places:[],local_events:[{...event,kind:"event"}]}});
    });
    await page.route("**/api/places",route=>route.fulfill({json:{libraries:[],others:[branch]}}));
    await page.goto(base.href,{waitUntil:"domcontentloaded"});
    const sign=page.locator(".home-clay-marker.library, .home-clay-marker.event").filter({hasText:"소리울도서관"});
    await page.locator(".home-clay-marker.library.time-label.news-count").filter({hasText:name}).waitFor();
    assert.equal(await sign.count(),1);
    assert.match(await sign.getAttribute("aria-label"),/소리울도서관.*오늘 휴관.*3건/);
    const badge=sign.locator(".news-badge");
    const title=await sign.locator("strong").boundingBox(), number=await badge.boundingBox();
    assert.ok(number.x>=title.x+title.width-1 && Math.abs(title.y-number.y)<4);
    await (near?sign:badge).click();
    const panel=page.locator(".place-details");
    await panel.locator(".venue-article").first().waitFor();
    const text=await panel.innerText();
    assert.match(text,/오늘 휴관/);
    assert.match(text,/길찾기/);
    assert.equal(text.match(/겨울독서문화교실/g)?.length,1);
    assert.equal(await panel.locator(".venue-article, .facility-notices li").count(),3);
    await panel.locator(".venue-article").first().click();
    await page.locator(".life-content").waitFor();
    await page.locator(".sheet-back").first().click();
    await panel.waitFor();
    assert.deepEqual(errors,[]);
    await page.close();
  }
  console.log("One library, time, notices, detail and back OK");
} finally {
  await browser.close();
}
