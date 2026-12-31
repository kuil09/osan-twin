// node scripts/check-weather-ui.mjs http://localhost:3381
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium } from "playwright-core";

const base = new URL(process.argv[2] || "http://localhost:3000");
assert.ok(["localhost","127.0.0.1","[::1]"].includes(base.hostname), "로컬 프리뷰만 사용하세요");
const out = process.env.SHOT_DIR || "/tmp/osan-weather-ui";
await mkdir(out,{recursive:true});
const home = {name:"공개 위치",lat:37.1523139,lon:127.073136,dong:"중앙동",address:"경기대로 307"};
const kst = clock => "2026-12-31T"+clock+"+09:00";
const browser = await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try {
  for (const width of (process.env.WIDTHS || "320,390,1280").split(",").map(Number)) {
    const page = await browser.newPage({
      viewport:{width,height:844},timezoneId:width===1280?"UTC":"Asia/Seoul",reducedMotion:"reduce",
      serviceWorkers:"block",isMobile:width<600,hasTouch:width<600,
    });
    page.setDefaultTimeout(10000);
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.addInitScript(value=>localStorage.setItem("osan-home",JSON.stringify(value)),home);
    const weather = {
      source:"kma",observed_at:kst("09:00"),label:"눈",temp_c:-2,sky_code:71,
      hourly:[],days:[{name:"내일",tmn:-9,tmx:1,pop:65}],
    };
    const air = {time:kst("10:00"),pm10:111,pm2_5:8};
    let calls=0,missing=false;
    await page.route("**/*",route=>{
      const u=new URL(route.request().url());
      if (u.origin!==base.origin) return route.abort();
      if (route.request().isNavigationRequest()) calls=0;
      if (u.pathname==="/api/live" && !calls++) return route.fulfill({
        json:{weather:missing?{...weather,source:"snapshot"}:weather,openmeteo:{air_current:air}},
      });
      if (u.pathname.startsWith("/api/")) return route.fulfill({status:503,json:{}});
      return route.continue();
    });
    const sky=page.locator(".brief-sky");
    const panel=page.locator(".weather-panel");
    const show=async()=>{
      await sky.click({force:true});
      await panel.waitFor();
    };
    const save=async name=>{
      assert.deepEqual(errors,[]);
      assert.deepEqual(await page.evaluate(()=>[...document.querySelectorAll(".brief-sky,.brief-sky > *,.daily-brief,.weather-panel,.detail-sheet")]
        .filter(e=>e.clientWidth && e.scrollWidth>e.clientWidth+1).map(e=>e.className)),[]);
      await page.screenshot({path:out+"/"+width+"-"+name+".png",animations:"disabled"});
    };
    const goto=async()=>{
      await page.goto(base.href,{waitUntil:"domcontentloaded"});
      await sky.waitFor();
      await page.clock.fastForward(1000);
    };
    await page.clock.install({time:new Date(kst("11:58"))});
    await page.clock.pauseAt(new Date(kst("11:59:30")));
    await goto();
    await sky.filter({hasText:/빙판 주의/}).waitFor();
    assert.match(await sky.innerText(),/미세 111㎍\/㎥ 추정/);
    await save("home");
    await show();
    assert.match(await panel.innerText(),/기상청 .*09:00 기준[\s\S]*빙판길[\s\S]*Open-Meteo .*10:00 기준/);
    await save("observations");
    await page.clock.fastForward(31_000);
    await panel.getByText(/현재 오산 날씨를 확인할 수 없어요/).waitFor();
    assert.doesNotMatch(await panel.innerText(),/빙판길|기상특보|09:00/);
    assert.match(await panel.innerText(),/미세먼지 추정 농도가 높아요/);
    assert.equal(calls,1);
    await save("expired-weather");
    await page.locator(".sheet-close").first().click({force:true});
    await sky.filter({hasText:/오산 날씨 확인/}).waitFor();
    assert.match(await sky.innerText(),/미세 111㎍\/㎥ 추정/);
    await show();
    await page.clock.fastForward(3_600_000);
    await panel.getByText(/최근 대기 자료를 받지 못했어요/).waitFor();
    assert.doesNotMatch(await panel.innerText(),/㎍/);
    await save("expired-both");

    await page.clock.fastForward(Date.parse(kst("23:59:30"))-await page.evaluate(()=>Date.now()));
    weather.observed_at=kst("22:00");
    air.time=kst("23:00");
    await goto();
    await sky.filter({hasText:/강수 65%/}).waitFor();
    await show();
    assert.match(await panel.innerText(),/내일 오산 날씨[\s\S]*1월 1일 예보[\s\S]*최저 -9° · 최고 1° · 강수 65%/);
    await save("tomorrow");
    await page.clock.fastForward(31_000);
    await panel.getByText(/현재 오산 날씨를 확인할 수 없어요/).waitFor();
    assert.doesNotMatch(await panel.innerText(),/내일 오산 날씨|빙판길|강수 65%|1월 2일/);
    assert.match(await panel.innerText(),/111㎍/);
    assert.equal(calls,1);
    await save("new-year");
    weather.observed_at="2027-01-01T00:00+09:00";
    missing=true;
    await goto();
    await sky.filter({hasText:/미세 111㎍\/㎥ 추정/}).waitFor();
    assert.doesNotMatch(await sky.innerText(),/빙판|눈|기상청/);
    await show();
    assert.match(await panel.innerText(),/현재 오산 날씨를 확인할 수 없어요[\s\S]*111㎍/);
    await save("air-only");
    console.log(width,"기상·대기 독립 만료, 내일 준비, 한국 자정 전환 통과");
    await page.close();
  }
} finally { await browser.close(); }
