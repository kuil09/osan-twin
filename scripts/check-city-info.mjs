import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base = process.argv[2] ?? "http://localhost:3000";
const browser = await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try {
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(18000);
  const errors=[];
  page.on("pageerror",e=>errors.push(e.message));
  await page.addInitScript(()=>localStorage.setItem("osan-home",JSON.stringify({
    name:"우리집",lat:37.159429,lon:127.076737,dong:"중앙동",address:"오산시"
  })));
  await page.goto(base,{waitUntil:"domcontentloaded"});
  const click=async text=>page.getByText(text,{exact:true}).first().click();
  const summary=async text=>page.locator("summary").filter({hasText:text}).first().click();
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
  await click("종량제봉투");
  await page.getByText(/종량제봉투 판매소 · 462건/).waitFor();
  await page.getByRole("group",{name:"판매소 지역"}).getByText("세마동").click();
  await page.getByText(/세마동 등록 내역/).first().waitFor();
  await click("주차장");
  await page.getByText(/공영주차장 · 26건/).waitFor();
  await page.getByText(/총 586면/).first().waitFor();
  await click("헌옷통");
  await page.getByText("서동로 103-14",{exact:true}).first().waitFor();
  await click("폐기물 요금");
  await page.getByText(/대형폐기물 수수료/).first().waitFor();
  assert.equal(await page.locator("input[type=search]").count(),0);
  console.log("facility, clothing and fee results OK");
  await page.locator(".sheet-close").click();
  await click("행사·공지");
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
