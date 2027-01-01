// node scripts/check-rail-journey.mjs http://localhost:3000 [--webkit]
import assert from "node:assert/strict";
import { chromium, webkit } from "playwright-core";

const base = process.argv[2] || "http://localhost:3000";
const mobile = process.argv.includes("--webkit");
const browser = mobile ? await webkit.launch() : await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try {
  // A shared station link must frame the station without a saved home, too.
  const shared=await browser.newPage({viewport:{width:390,height:820},isMobile:mobile,hasTouch:mobile});
  try {
    await shared.goto(base+"/#site-osan-station",{waitUntil:"domcontentloaded"});
    await shared.locator(".station-panel").getByRole("group",{name:"교통수단"}).waitFor();
    for (const [width,height] of [[390,820],[320,568],[568,320],[844,390],[1280,800]]) {
      await shared.setViewportSize({width,height});
      await shared.waitForFunction(()=>{
        const station=document.querySelector('.map-sign.station[data-name="오산역"]')?.getBoundingClientRect();
        const sheet=document.querySelector(".station-panel")?.getBoundingClientRect();
        const map=document.querySelector(".map-labels")?.getBoundingClientRect();
        if (!station || !sheet || !map) return false;
        const right=sheet.left>map.left ? sheet.left : map.right;
        const bottom=sheet.left>map.left ? map.bottom : sheet.top;
        return Math.abs(station.left+station.width/2-(map.left+right)/2)<8 &&
          station.top>=map.top && station.bottom+40<bottom &&
          document.elementFromPoint(station.x+station.width/2,station.y+station.height/2)?.closest(".map-sign.station");
      },null,{timeout:25000});
      if (process.env.SHOT_DIR) await shared.screenshot({path:process.env.SHOT_DIR+"/station-"+width+".png"});
    }
    await shared.locator(".station-panel").getByRole("button",{name:"닫기",exact:true}).click();
    await shared.locator(".station-panel").waitFor({state:"detached"});
    assert.equal(await shared.evaluate(()=>localStorage.getItem("osan-home")),null);
  } finally {await shared.close();}
  for (const width of [320,390,1280]) {
    const page = await browser.newPage({viewport:{width,height:820}, isMobile:mobile,hasTouch:mobile,timezoneId:"America/Los_Angeles"});
    const errors = [];
    page.setDefaultTimeout(10000);
    page.on("pageerror", error => errors.push(error.message));
    await page.addInitScript(() => localStorage.setItem("osan-home",JSON.stringify({
      name:"오산역",address:"역광장로 59",lat:37.14547,lon:127.06671,dong:"중앙동"
    })));
    await page.clock.setFixedTime(new Date("2027-01-01T00:05:00+09:00"));
    await page.goto(base + "/#site-osan-station",{waitUntil:"domcontentloaded"});
    const panel = page.locator(".station-times");
    const card = panel.locator(".rail-ticket");
    const button = name => panel.getByRole("button",{name,exact:true});
    const fits = async name => {
      const dims = await panel.evaluate(el=>[el.clientWidth,el.scrollWidth]);
      assert.ok(dims[0] >= 170 && dims[1] <= dims[0]+1, name + ": " + dims);
      const options=panel.getByRole("group",{name:"교통수단"});
      const active=name==="bus" ? 2 : name==="rail" ? 1 : 0;
      const sources=["metro","rail","coach"].map(id=>"/clay/station-"+id+".webp");
      const images=options.locator("img");
      await images.evaluateAll(els=>Promise.all(els.map(img=>img.decode())));
      assert.deepEqual(await images.evaluateAll(els=>els.map(img=>img.getAttribute("src"))),sources);
      const labels=["1호선 전철","일반열차","시외·공항버스"];
      for(const [i,label] of labels.entries()) {
        const tab=options.getByRole("button",{name:label,exact:true});
        assert.equal(await tab.getAttribute("aria-pressed"),String(i===active));
        assert.equal(await tab.locator('svg[aria-hidden="true"]').count(),Number(i===active));
        assert.ok(await tab.evaluate(t=>t.offsetHeight>=44 && t.scrollWidth<=t.clientWidth+1));
      }
      const vehicle=panel.locator(".rail-ticket img, .station-next img");
      if(await vehicle.count())assert.equal(await vehicle.getAttribute("src"),sources[active]);
      if (process.env.SHOT_DIR) await page.screenshot({path:process.env.SHOT_DIR+"/rail-"+width+"-"+name+".png"});
    };
    const at = async instant => {
      await page.clock.setFixedTime(new Date(instant + "+09:00"));
      await page.evaluate(()=>document.dispatchEvent(new Event("visibilitychange")));
    };
    try {
      await card.waitFor();
      await page.evaluate(()=>document.querySelector("nextjs-portal")?.remove());
      assert.match(await panel.innerText(),/신정/);
      assert.match(await card.innerText(),/전날 운행분/);
      assert.match(await card.innerText(),/15분 후/);
      assert.match(await card.innerText(),/병점 종착/);
      await card.scrollIntoViewIfNeeded();
      await fits("midnight");
      await at("2027-01-01T00:21:00");
      await card.getByText("05:41",{exact:true}).waitFor();
      assert.equal(await panel.locator(".station-late").count(),0);
      await button("토요일").click();
      assert.match(await card.innerText(),/직접 선택/);
      assert.doesNotMatch(await card.innerText(),/분 후/);
      await button("오늘로 돌아가기").click();
      await button("내일 보기").click();
      assert.match(await card.innerText(),/내일 운행 · 토요일/);
      await button("오늘로 돌아가기").click();
      await at("2027-01-04T08:00:00");
      await card.getByText("오늘 운행 · 평일").waitFor();
      const bands = panel.locator(".rail-bands button");
      let departures = 0;
      for (const band of await bands.all()) {
        await band.click();
        const visible = await panel.locator(".rail-stop").count();
        assert.equal(visible,Number((await band.innerText()).match(/(\d+)편/)[1]));
        departures += visible;
      }
      assert.equal(departures,87);
      assert.match(await panel.locator(".rail-flow").innerText(),/다음 날/);
      await panel.getByLabel("종착역 선택").selectOption("병점");
      await button("급행만").click();
      assert.match(await card.innerText(),/없어요/);
      await button("초기화").click();
      await button("급행만").click();
      assert.equal(await panel.locator(".rail-flow .rail-service").count(),0);
      await fits("express");
      await button("하행 · 평택 방면").click();
      await at("2027-01-04T23:50:00");
      await card.getByText("오늘 운행 종료").waitFor();
      assert.match(await card.innerText(),/내일 첫차/);
      await button("일반열차").click();
      assert.equal(await panel.locator(".rail-stop").count(),6);
      assert.equal(await panel.getByRole("link",{name:/승차권 예매/}).getAttribute("href"),"https://www.korail.com/");
      await fits("rail");
      await button("시외·공항버스").click();
      await panel.locator(".station-transfer").waitFor();
      await fits("bus");
      assert.deepEqual(errors,[]);
      console.log("철도 시간표 확인",width);
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
