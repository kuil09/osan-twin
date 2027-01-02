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
  const start=Date.parse("2027-01-04T13:59:10+09:00");
  await page.clock.install({time:new Date(start)});
  const data=await (await page.request.get(root+"/api/places")).json();
  const all=[...data.clinics,...data.pharmacies,...data.libraries,...data.others];
  const before={tone:"soon",text:"진료 14:00까지"};
  const end={tone:"closed",text:"오늘 진료 종료"};
  const reopen={tone:"open",text:"진료 17:30까지"};
  let count=0, selectedId;
  await page.route("**/api/places",async route=>{
    const n=++count;
    if(n===3)return route.fulfill({status:503,body:"{}"});
    const clinics=all.filter(i=>i.kind==="clinic" && (n!==6 || i.id!==selectedId)).map(p=>({
      ...p,checked_at:new Date(start+(n-1)*60000).toISOString(),
      hours:{1:n<=2?"0900-1400":"0900-1730"},
      ...(n===5 && p.id===selectedId ? {addr:"경기도 오산시 새 주소",shareable:false} : {}),
    }));
    await route.fulfill({json:{validUntil:start+n*60000,clinics:n===2?[]:clinics,others:n===2?clinics:[]}});
  });
  await page.route(/\/api\/(buses|feeds|live|its|traffic)(\?|$)/,r=>r.fulfill({status:503,body:"{}"}));
  await page.goto(root+"/map",{waitUntil:"domcontentloaded"});
  await page.waitForSelector(".map-labels button");
  await page.mouse.move(800,370);
  for(let i=0;i<17;i++)await page.mouse.wheel(0,-115);
  const next=async()=>{
    const response=page.waitForResponse(res=>new URL(res.url()).pathname==="/api/places");
    await page.clock.fastForward(65000);
    await (await response).finished();
  };
  const labels=page.locator(".map-life.clinic");
  await labels.first().waitFor();
  const name=(await labels.first().innerText()).split("\n")[0];
  selectedId=all.find(p=>p.name===name)?.id;
  assert.ok(selectedId);
  await labels.first().evaluate(el=>el.click());
  const panel=page.locator(".map-detail");
  await panel.getByText(before.text).waitFor();
  await shot("initial");
  await next();
  await panel.getByText(end.text).waitFor();
  await labels.filter({hasText:name}).filter({hasText:end.text}).first().waitFor();
  assert.doesNotMatch(await panel.innerText(),/곧 마감|14:00/);
  await shot("closed");
  await next();
  await panel.getByText(end.text).waitFor({state:"hidden"});
  assert.equal(await panel.locator("h2").innerText(),name);
  assert.doesNotMatch(await panel.innerText(),/오늘 진료 종료|곧 마감|14:00/);
  assert.equal(await panel.locator("[data-directions],a[href^='tel:']").count(),0);
  await next();
  await panel.getByText(reopen.text).waitFor();
  assert.equal(await panel.locator("h2").innerText(),name);
  await next();
  await panel.getByText("경기도 오산시 새 주소",{exact:false}).waitFor();
  assert.equal(await panel.getByRole("button",{name:/공유하기/}).count(),0);
  await next();
  await panel.waitFor({state:"detached"});
  await labels.filter({hasText:name}).waitFor({state:"detached"});
  await labels.first().evaluate(el=>el.click());
  await panel.getByText("닫기").click();
  await next();
  await page.waitForTimeout(300);
  assert.equal(await panel.count(),0);
  assert.equal(count,7);
  assert.deepEqual(errors,[]);
  console.log("Closing, failure, recovery, moved address, removal and dismissal verified.",count);
}catch(error){await shot("failure");console.log(errors,(await page.locator("body").innerText()).slice(-270));throw error}
finally{await browser.close()}
