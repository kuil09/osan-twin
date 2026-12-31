// node scripts/check-apartment-ui.mjs http://localhost:3000
import {chromium} from "playwright-core";
import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";

const base=new URL(process.argv[2]||"http://localhost:3000").origin;
const out=process.env.SHOT_DIR;
if(out) await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try {
  const page=await browser.newPage({viewport:{width:390,height:844},serviceWorkers:"block",timezoneId:"America/Los_Angeles",reducedMotion:"reduce"});
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  page.setDefaultTimeout(10000);
  await page.clock.install({time:new Date("2027-01-04T16:50:00+09:00")});
  await page.clock.pauseAt(new Date("2027-01-04T16:59:59+09:00"));
  await page.addInitScript(()=>localStorage.setItem("osan-home",JSON.stringify({
    name:"우리집",lat:37.159429,lon:127.076737,dong:"중앙동",address:"경기도 오산시"
  })));
  let calls=0;
  await page.route("**/*",async route=>{
    const {origin,pathname}=new URL(route.request().url());
    if(origin!==base)return route.abort();
    if(pathname==="/api/nearby"){calls++;return route.continue();}
    if(pathname.startsWith("/api/") && !pathname.startsWith("/api/data/"))return route.fulfill({status:503,json:{}});
    return route.continue();
  });
  const panel=page.locator(".detail-sheet");
  const shot=async title=>{if(out)await page.screenshot({path:out+"/"+title+".png",animations:"disabled"})};
  const press=name=>page.getByRole("button",{name,exact:true}).first().click();
  const lift=panel.locator(".today-row").filter({hasText:"승강기 로프"});
  const fire=panel.locator(".today-row").filter({hasText:"소방시설 점검"});
  await page.goto(base,{waitUntil:"domcontentloaded"});
  await press("동네 변화");
  await lift.waitFor();
  assert.match(await lift.innerText(),/업체 입찰 마감 2027\.01\.04 17:00/);
  assert.doesNotMatch(await lift.innerText(),/의견 마감|신청|모집/);
  await lift.click();
  await panel.locator(".life-content").waitFor();
  assert.match(await panel.innerText(),/20대[\s\S]*운행을 멈추는 날짜는 공고에 없습니다/);
  assert.equal(await panel.locator(".life-content a[href^='https://www.k-apt.go.kr/']").count(),1);
  assert.equal(await panel.locator(".life-content button").count(),0);
  await shot("elevator");
  await page.clock.fastForward(1100);
  await panel.getByText(/공고가 마감됐어요/).waitFor();
  assert.match(await panel.innerText(),/업체 입찰 종료/);
  await panel.locator(".sheet-back").click();
  await fire.waitFor();
  assert.equal(await lift.count(),0);
  await fire.click();
  await panel.locator(".life-content").waitFor();
  assert.match(await panel.innerText(),/세대별 방문 일정은 정해지지 않았습니다/);
  await shot("fire");
  await panel.locator(".sheet-back").click();
  await panel.locator(".today-row").filter({hasText:"환승주차장"}).click();
  await panel.locator(".life-content").waitFor();
  assert.match(await panel.innerText(),/2028년 7월 31일/);
  assert.equal(await panel.getByRole("link",{name:/토지이음 고시/}).count(),1);
  await panel.locator(".sheet-close").click();
  await panel.waitFor({state:"hidden"});
  await press("행사·공지");
  await page.clock.resume();
  await panel.locator(".cal-selected").waitFor();
  assert.doesNotMatch(await panel.innerText(),/승강기 로프|소방시설 점검/);
  assert.equal(calls,1);
  assert.deepEqual(errors,[]);
  console.log("아파트 업체 선정·시 고시, 17시 경계와 배지용 목록 종료, 예매와 구분 OK");
} finally { await browser.close(); }
