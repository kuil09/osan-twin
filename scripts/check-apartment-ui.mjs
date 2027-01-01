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
  await panel.locator(".sheet-back").click();
  assert.equal(calls,1);
  let at=Date.parse("2027-01-04T17:00:00.100+09:00");
  for (const [title,lastDay] of [["대원2동 신청사","2027-01-31"],["동부대로 대원지하차도","2027-03-31"]]) {
    const work=title.includes("지하차도");
    const row=work ? panel.getByRole("link",{name:/대원지하차도/}) : panel.locator(".today-row").filter({hasText:title});
    const article=work ? page.locator(".site-panel") : panel;
    const edge=Date.parse(lastDay+"T23:59:59.000+09:00");
    const refresh=page.waitForResponse(r=>r.url()===base+"/api/nearby" && r.ok());
    await page.clock.fastForward(edge-at);
    await (await refresh).finished();
    await row.click();
    const content=work ? article.getByRole("region",{name:"공사 안내"}) : article.locator(".life-content");
    await content.waitFor();
    if(work) assert.match(await article.innerText(),/터파기|구조물을 설치/);
    await page.clock.fastForward(1100);
    at=edge+1100;
    await article.getByText("지난 사업 안내").waitFor();
    assert.doesNotMatch(await article.innerText(),/영향을 받는 주민|부지 보상|지하차도 공사|개통됐|구조물을 설치|공사 중/);
    assert.equal(await content.count(),0);
    assert.equal(await article.locator("a[href^='https://www.osancouncil.go.kr/']").count(),1);
    await article.locator(".sheet-back").click();
    await panel.locator(".today-row").first().waitFor();
    assert.equal(await row.count(),0);
  }
  await panel.locator(".sheet-close").click();
  await panel.waitFor({state:"hidden"});
  await press("행사·공지");
  await page.clock.resume();
  await panel.locator(".cal-selected").waitFor();
  assert.doesNotMatch(await panel.innerText(),/승강기 로프|소방시설 점검/);
  assert.equal(calls,3); // one scheduled refresh per jump of more than a minute
  assert.deepEqual(errors,[]);
  console.log("아파트 업체 선정·시 고시, 입찰 17시·공사 안내 자정 만료와 원문 유지, 예매와 구분 OK");
} finally { await browser.close(); }
