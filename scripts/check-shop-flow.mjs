// node scripts/check-shop-flow.mjs http://localhost:3370
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
const base=process.argv[2] || "http://localhost:3000";
const browser=await chromium.launch({channel:"chrome"});
try {
  const page=await browser.newPage({viewport:{width:320,height:760},timezoneId:"Asia/Seoul", reducedMotion:"reduce"});
  page.setDefaultTimeout(15000);
  const place={name:"공개 위치",lat:37.1883005,lon:127.0408253,dong:"세마동",address:"독산성로 419"};
  let loading=false,requests=0;
  await page.addInitScript(home=>localStorage.setItem("osan-home",JSON.stringify(home)),place);
  await page.route("**/_next/static/chunks/*.js*",async route=>{
    if (!loading) return route.continue();
    const response=await route.fetch();
    if ((await response.text()).includes("shop-MA010120220801372534")) {
      requests++;
      if(requests===1) return route.abort();
    }
    await route.fulfill({response});
  });
  await page.goto(base,{waitUntil:"domcontentloaded"});
  await page.locator(".home-clay-marker.home").waitFor();
  await page.getByRole("button",{name:"지금 주변",exact:true}).click();
  const panel=page.locator(".shop-list");
  const summary=panel.locator("summary");
  await summary.waitFor();
  assert.equal(await panel.locator(".health-row").count(),0);
  loading=true;
  await summary.click();
  await panel.locator(".nearby-retry").click();
  const rows=panel.locator(".health-row");
  await rows.first().waitFor();
  assert.equal(requests,2);
  assert.match(await rows.first().innerText(),/74m/);
  assert.doesNotMatch(await panel.innerText(),/미림헤어샵|정옥숯불갈비/);
  const select=panel.locator("select");
  await select.selectOption("편의점");
  const first=await rows.first().locator("b").innerText();
  assert.ok(first && await rows.count()>1);
  await rows.first().click();
  const detail=page.locator(".place-details");
  await detail.waitFor();
  assert.ok((await detail.innerText()).includes(first));
  assert.match(await detail.innerText(),/종량제봉투 판매소/);
  assert.doesNotMatch(await detail.innerText(),/영업 중|수수료|미확인/);
  assert.equal(await page.locator(".map-labels").getByText(first,{exact:true}).count(),0);
  await page.goBack();
  await rows.first().waitFor();
  assert.equal(await select.inputValue(),"편의점");
  assert.equal(await rows.first().locator("b").innerText(),first);
  assert.equal(requests,2);
  assert.ok(await panel.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  console.log("세마동 가게 74m, 2km 목록, 업종 선택/뒤로가기, 실패 후 재시도, 추가 마커 없음 OK");
} finally { await browser.close(); }
