// node scripts/check-daily-dates.mjs http://localhost:3373
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright-core";
const base=process.argv[2] || "http://localhost:3000";
const out=process.env.SHOT_DIR || "/tmp/osan-dates";
const browser=await chromium.launch({channel:"chrome"});
const home={name:"공개 위치",lat:37.1523139,lon:127.073136,dong:"중앙동",address:"경기대로 307"};
const today="2026-12-31T11:00:00+09:00";
const weather={source:"openmeteo",temp_c:2,label:"구름 조금",sky_code:2,observed_at:today,
  days:[{name:"오늘",tmn:-7,tmx:8,pop:0},{name:"내일",tmn:-11,tmx:-2,pop:75}],hourly:[]};
await mkdir(out,{recursive:true});
try {
  for(const width of [320,390,1280]) {
    const page=await browser.newPage({viewport:{width,height:844},timezoneId:"Asia/Seoul",reducedMotion:"reduce"});
    const errors=[];
    let requests=0;
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",req=>{if(new URL(req.url()).pathname==="/api/places")requests++});
    const save=async name=>{
      await page.screenshot({path:out+"/"+width+"-"+name+".png",animations:"disabled"});
      assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll(".detail-sheet,.daily-brief,.health-dates,.weather-panel,.health-row")]
        .filter(e=>e.scrollWidth>e.clientWidth+1).map(el=>el.className)),[]);
    };
    page.setDefaultTimeout(15000);
    await page.addInitScript(h=>localStorage.setItem("osan-home",JSON.stringify(h)),home);
    await page.clock.setFixedTime(new Date(today));
    await page.route("**/api/live",r=>r.fulfill({json:{weather}}));
    await page.route(/\/api\/(arrivals|buses|feeds|traffic|its)(\?|$)/,r=>r.fulfill({status:503,body:"{}"}));
    const getNearby=page.waitForResponse(r=>new URL(r.url()).pathname==="/api/nearby");
    await page.goto(base,{waitUntil:"domcontentloaded"});
    const nearby=await (await getNearby).json();
    const all=nearby.places.filter(p=>p.kind==="pharmacy"||p.kind==="clinic");
    const holiday=all.filter(p=>p.hours?.holiday);
    assert.ok(all.length>90 && holiday.length>8);
    await page.locator(".home-clay-marker.home").waitFor();
    await page.getByRole("button",{name:"내일 준비",exact:true}).click();
    const sky=page.locator(".brief-sky");
    await sky.filter({hasText:"75%"}).waitFor();
    await sky.click();
    const panel=page.locator(".detail-sheet");
    await panel.getByText("내일 오산 날씨",{exact:true}).waitFor();
    assert.match(await panel.innerText(),/1월 1일 예보[\s\S]*최저 -11° · 최고 -2° · 강수 75%[\s\S]*지금 오산은/);
    await save("forecast");
    await panel.locator(".sheet-close").click();
    const link=page.locator(".brief-health");
    assert.doesNotMatch(await link.innerText(),/진료 중|영업 중/);
    await link.click();
    const schedule=panel.locator(".health-dates [aria-pressed=true]");
    await schedule.filter({hasText:"신정"}).waitFor();
    const rows=panel.locator(".health-row");
    const clinic=await rows.count();
    const open=await rows.locator('[data-open="true"]').count();
    await panel.locator(".health-kind button").last().click();
    const total=clinic+await rows.count();
    const planned=open+await rows.locator('[data-open="true"]').count();
    assert.equal(total,all.length);
    assert.equal(planned,holiday.length);
    assert.doesNotMatch(await panel.innerText(),/미확인|진료 중|영업 중|오늘 휴진/);
    await save("holiday");
    await rows.first().click();
    await panel.locator(".opening-plan time[datetime='2027-01-01']").waitFor();
    await save("detail");
    await page.goBack();
    await schedule.filter({hasText:"신정"}).waitFor();
    assert.match(await panel.locator(".health-kind [aria-pressed=true]").innerText(),/약국/);
    await panel.locator(".health-dates button").first().click();
    await schedule.filter({hasText:"오늘"}).waitFor();
    await rows.first().click();
    await panel.locator(".opening-plan time[datetime='2026-12-31']").waitFor();
    await panel.locator(".sheet-close").click();
    await page.getByRole("button",{name:"아침 출발",exact:true}).click();
    await link.click();
    await schedule.filter({hasText:"오늘"}).waitFor();
    assert.equal(requests,1);
    assert.deepEqual(errors,[]);
    console.log(width,{total,planned,requests},"current, holiday, detail and back OK");
    await page.close();
  }
} finally { await browser.close(); }
