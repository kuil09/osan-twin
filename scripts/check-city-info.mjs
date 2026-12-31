import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base = process.argv[2] ?? "http://localhost:3000";
const browser = await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try {
  const page=await browser.newPage({viewport:{width:Number(process.env.WIDTH||390),height:844}});
  page.setDefaultTimeout(18000);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.addInitScript(()=>localStorage.setItem("osan-home",JSON.stringify({
    name:"우리집",lat:37.148084,lon:127.091019,dong:"대원2동",address:"오산시"
  })));
  await page.goto(base,{waitUntil:"domcontentloaded"});
  const click=async text=>page.getByText(text,{exact:true}).first().click();
  const summary=async text=>page.locator("summary").filter({hasText:text}).first().click();
  let bagLoads=0,fullLoads=0;
  page.on("request",r=>{if(new URL(r.url()).pathname==="/api/osan-catalog")fullLoads++});
  await page.route("**/api/osan-catalog/bag-stores",r=>++bagLoads===1?r.fulfill({status:503}):r.continue());
  await click("지금 주변");
  await summary("가까운 생활시설");
  await page.locator(".parking-free").first().waitFor();
  const lots = page.locator('a[href^="https://map.kakao.com/link/to/"]');
  assert.equal(await lots.count(), 5);
  for (const row of await lots.allTextContents()) {
    assert.match(row, /총 \d+면/);
    assert.match(row, /무료/);
  }
  await click("어린이집");
  await page.locator('a[href^="https://map.kakao.com/link/to/"]').first().waitFor();
  await summary("가까운 생활시설");
  await summary("생활정보 ·");
  await click("다시 시도");
  await click("종량제봉투");
  await page.getByText(/종량제봉투 판매소 · 462건/).waitFor();
  // #61. The store at this public test point belongs to 중앙동 in the registry.
  const district=name=>page.getByRole("group",{name:"판매소 지역"}).getByText(name,{exact:true});
  const firstStore=page.locator(".catalog-body .today-row").first();
  assert.equal(await district("모든 동").getAttribute("aria-pressed"),"true");
  assert.match(await firstStore.textContent(),/오렌지마트.*성호대로 264.*0m/);
  await district("대원동").click();
  assert.match(await firstStore.textContent(),/대원마트.*695m/);
  await district("모든 동").click();
  assert.match(await firstStore.textContent(),/오렌지마트.*성호대로 264.*0m/);
  await district("세마동").click();
  await page.getByText(/세마동 등록 내역/).first().waitFor();
  const body=page.locator(".catalog-body");
  const street=body.locator("select").first();
  await body.locator('a[href*="/link/to/"]').first().waitFor();
  await street.selectOption({label:"수목원로"});
  assert.ok((await body.locator(".today-row").count())>0);
  for (const row of await body.locator(".today-row").allTextContents()) assert.match(row,/수목원로/);
  assert.ok(await body.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  if(process.env.SHOT_DIR) {
    await body.scrollIntoViewIfNeeded();
    await page.screenshot({path:process.env.SHOT_DIR+"/seller.png"});
  }
  await page.getByRole("group",{name:"판매소 지역"}).getByText("남촌동").click();
  assert.equal(await street.inputValue(),"");
  const sort=body.locator("select").last();
  await sort.selectOption("name");
  const names=await body.locator(".today-row strong").allTextContents();
  assert.ok(names.length>1);
  assert.deepEqual(names,[...names].sort(new Intl.Collator("ko",{numeric:true,sensitivity:"base"}).compare));
  await district("모든 동").click();
  assert.equal(await sort.inputValue(),"name");
  await sort.selectOption("distance");
  await street.selectOption({label:"성호대로"});
  assert.match(await firstStore.textContent(),/오렌지마트.*성호대로 264.*0m/);
  await click("주차장");
  await page.getByText(/공영주차장 · 26건/).waitFor();
  await page.getByText(/총 586면/).first().waitFor();
  await click("헌옷통");
  await page.getByText("서동로 103-14",{exact:true}).first().waitFor();
  await click("폐기물 요금");
  await page.getByText(/대형폐기물 수수료/).first().waitFor();
  await click("착한가격업소");
  await summary("오색전 가맹점");
  assert.equal(await body.locator('a[href*="foodsafetykorea.go.kr"]').count(),3);
  await click("종량제봉투");
  await page.getByText(/오산시 등록 내역/).waitFor();
  assert.equal(bagLoads,2);
  assert.equal(fullLoads,0);
  assert.doesNotMatch(await body.innerText(),/2020년|통계/);
  assert.equal(await page.locator("input[type=search]").count(),0);
  console.log("facility, clothing and fee results OK");
  await page.locator(".sheet-close").click();
  await click("행사·공지");
  await click("공지·소식");
  await summary("오산시청 공식 공지");
  await page.getByText("시청 게시판 전체 보기 ↗").waitFor();
  await summary("오산시청 공식 공지");
  await summary("시장·국회의원");
  await click("시의회");
  await page.locator("article.today-row").first().waitFor();
  assert.ok((await page.locator("article.today-row small").allTextContents()).every(s=>s.includes("시의회")));
  await click("예산 비교");
  await page.waitForFunction(()=>document.querySelectorAll("article.today-row").length>=2);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);
  console.log("notice and activity filters OK");
} finally {
  await browser.close();
}
