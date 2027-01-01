// Run exclusively against a disposable local development instance.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
if (!/^\d{4,5}$/.test(process.argv[2]??"") || process.env.OSAN_DISPOSABLE_DB!=="yes") throw Error("A disposable local development database is required.");
const base="http://127.0.0.1:"+process.argv[2];
const browser=await chromium.launch({channel:"chrome"});
try {
  const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:"Asia/Seoul"});
  const requests=[], errors=[];
  page.setDefaultTimeout(40000);
  page.on("pageerror",error=>errors.push(error.message));
  await page.route("**/*",r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
  await page.route(/\/api\/(arrivals|buses|live|traffic|its|water|feeds)/,r=>r.fulfill({status:503,body:"{}"}));
  await page.addInitScript(()=>localStorage.setItem("osan-home",JSON.stringify({name:"공개 위치",lat:37.1883005,lon:127.0408253,dong:"세마동",address:"독산성로 419"})));
  page.on("request",req=>{
    if(["POST","PATCH"].includes(req.method()) && /\/api\/(posts|reports)$/.test(req.url()))requests.push(req.postDataJSON());
  });
  const go=async()=>{
    // On the required Next development server, its bottom-left indicator
    // overlaps the first dock button's centre at this viewport width.
    await page.getByRole("button",{name:"생활편의",exact:true}).click({position:{x:48,y:22}});
    await page.locator(".shop-list summary").click();
    await page.locator(".shop-list .health-row").first().click();
    await page.locator(".shop-feedback").waitFor();
  };
  await page.goto(base,{waitUntil:"domcontentloaded"});
  await go();
  const section=page.locator(".shop-feedback");
  const button=text=>section.getByRole("button",{name:text,exact:typeof text==="string"});
  await section.locator("summary").first().click();
  await button("공사 중").click();
  await button(/제보하기/).click();
  await section.getByText("주민 제보 · 공사 중").waitFor();
  await button("맞아요 0").click();
  await button("맞아요 1").click();
  await section.getByText("이미 의견을 남긴 제보입니다.").waitFor();
  await section.locator("summary").last().click();
  const input=section.locator("textarea");
  await input.fill("외부 링크 https://example.org/");
  await button("검토 요청").click();
  await section.getByText(/연락처·주소·링크 없이/).waitFor();
  const message="이번 주말은 쉬어요.";
  await input.fill(message);
  await button("검토 요청").click();
  await section.getByText(/승인된 소식만/).waitFor();
  assert.equal(await input.inputValue(),"");
  await page.goBack();
  await section.getByText(message).waitFor();
  await button("공개").click();
  await section.getByText("공개했어요.").waitFor();
  await page.locator(".shop-list .health-row").first().click();
  await section.getByText(message).waitFor();
  assert.deepEqual(Object.keys(requests[0]).sort(),["kind","target_id"]);
  assert.ok(!requests.some(item=>"lon" in item||"lat" in item||"place_name" in item));
  assert.deepEqual(errors,[]);
  console.log("Local review only. Confirm → submit → vote → duplicate → rejected contact → review → publish OK");
} finally {await browser.close()}
