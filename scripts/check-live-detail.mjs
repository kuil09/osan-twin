// Exercise a real WebGL selection with mock operating states across the poll boundary.
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";

const root = process.argv[2] || "http://localhost:3000";
const dir = process.env.SHOT_DIR;
if (dir) await mkdir(dir,{recursive:true});
const browser = await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const page = await browser.newPage({viewport:{width:1280,height:800},timezoneId:"Asia/Seoul"});
page.setDefaultTimeout(18000);
const shot = async id => {if(dir)await page.screenshot({path:dir+"/"+id+".png"})};
const errors=[];
page.on("pageerror",e=>errors.push(e.message));
try {
  await page.clock.install({time:new Date("2026-12-31T13:59:10+09:00")});
  const data=await (await page.request.get(root+"/api/places")).json();
  const all=[...data.clinics,...data.pharmacies,...data.libraries,...data.others];
  const before={tone:"soon",text:"진료 14:00까지"};
  const end={tone:"closed",text:"오늘 진료 종료"};
  const reopen={tone:"open",text:"진료 17:30까지"};
  let count=0;
  await page.route("**/api/places",async route=>{
    const n=++count;
    if(n===3)return route.fulfill({status:503,body:"{}"});
    const activity=n===1?before:n===2?end:reopen;
    const clinics=all.filter(i=>i.kind==="clinic").map(p=>({...p, open:n!==2, closing_soon:n===1, activity}));
    await route.fulfill({json:{clinics:n===2?[]:clinics,others:n===2?clinics:[]}});
  });
  await page.route(/\/api\/(buses|feeds|live|its|traffic)(\?|$)/,r=>r.fulfill({status:503,body:"{}"}));
  await page.goto(root+"/map",{waitUntil:"domcontentloaded"});
  await page.waitForSelector(".map-labels button");
  await page.mouse.move(800,370);
  for(let i=0;i<17;i++)await page.mouse.wheel(0,-115);
  const labels=page.locator(".map-life.clinic");
  await labels.first().waitFor();
  const name=(await labels.first().innerText()).split("\n")[0];
  await labels.first().evaluate(el=>el.click());
  const panel=page.locator(".map-detail");
  await panel.getByText(before.text).waitFor();
  await shot("initial");
  await page.clock.fastForward(65000);
  await panel.getByText(end.text).waitFor();
  assert.match(await labels.filter({hasText:name}).first().innerText(),/오늘 진료 종료/);
  assert.doesNotMatch(await panel.innerText(),/곧 마감|14:00/);
  await shot("closed");
  await page.clock.fastForward(65000);
  await panel.getByText(end.text).waitFor({state:"hidden"});
  assert.equal(await panel.locator("h2").innerText(),name);
  assert.doesNotMatch(await panel.innerText(),/오늘 진료 종료|곧 마감|14:00/);
  await page.clock.fastForward(65000);
  await panel.getByText(reopen.text).waitFor();
  assert.equal(await panel.locator("h2").innerText(),name);
  await panel.getByText("닫기").click();
  await page.clock.fastForward(65000);
  await page.waitForTimeout(300);
  assert.equal(await panel.count(),0);
  assert.ok(count>=5);
  assert.deepEqual(errors,[]);
  console.log("Same selected ID survived closing, others, failure and reopening. Dismissal preserved.",count);
}catch(error){await shot("failure");console.log(errors,(await page.locator("body").innerText()).slice(-270));throw error}
finally{await browser.close()}
