import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import leaders from "../src/lib/live/civic-leaders.json" with {type:"json"};
import councillors from "../src/lib/live/civic-council.json" with {type:"json"};
import activities from "../src/lib/civic.json" with {type:"json"};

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
  await click("생활편의");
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
  await body.getByRole("heading",{name:"대형폐기물 수수료"}).waitFor();
  await body.getByLabel("품목").selectOption({label:"카페트"});
  assert.equal(await body.locator(".catalog-fee").count(),1);
  assert.equal(await body.locator(".catalog-fee h4").count(),0);
  const specs=await body.locator(".catalog-fee dl div").allTextContents();
  assert.deepEqual(specs,["1㎡ 이상4,000원","1㎡ 미만2,000원"]);
  assert.ok(await body.evaluate(e=>e.scrollWidth<=e.clientWidth+1));
  if (process.env.SHOT_DIR) await body.screenshot({path:process.env.SHOT_DIR+"/fees.png"});
  await click("착한가격업소");
  await summary("음식점 위생등급 확인");
  assert.equal(await body.locator('a[href*="foodsafetykorea.go.kr"]').count(),3);
  await click("종량제봉투");
  await page.getByText(/오산시 등록 내역/).waitFor();
  assert.equal(bagLoads,2);
  assert.equal(fullLoads,0);
  assert.doesNotMatch(await body.innerText(),/2020년|통계/);
  assert.equal(await page.locator("input[type=search]").count(),0);
  console.log("facility, clothing and fee results OK");
  await page.locator(".sheet-close").click();
  await click("일정·공지");
  await click("공지·소식");
  await summary("오산시청 공식 공지");
  await page.getByText("시청 게시판 전체 보기 ↗").waitFor();
  await summary("오산시청 공식 공지");
  let activityLoads=0;
  await page.route("**/api/civic-feed",route=>++activityLoads===1 ? route.fulfill({status:503}) :
    route.fulfill({json:{items:[...activities].sort((a,b)=>b.date.localeCompare(a.date)),
      checkedAt:"2027-01-01 03:58",refreshed:true,councilRefreshed:true}}));
  await page.locator('.cal-notices a[href="#civic"]').click();
  const civic=page.locator(".civic-feed");
  await page.locator(".civic-sheet").getByRole("heading",{name:"오산시장·국회의원·시의회 활동"}).waitFor();
  assert.equal(new URL(page.url()).hash,"#civic");
  const filter=name=>civic.locator(".civic-roles, .civic-topics, .civic-count").getByRole("button",{name,exact:true});
  const cards=civic.locator("article.today-row");
  await cards.first().waitFor();
  await civic.locator(".civic-retry button").click();
  await civic.getByText(/2027-01-01 03:58 한국시간 목록 갱신/).waitFor();
  assert.equal(activityLoads,2);
  const chooser=civic.locator(".civic-people select");
  const channels=civic.locator(".civic-channels");
  const expectChannels=async person=>{
    const links=channels.locator("header a, .civic-outlets a");
    const fb=person.channels.find(c=>c.label==="페이스북");
    const entry=channels.locator(".civic-fb-launch > :is(button,a)");
    assert.equal(await entry.count(),1);
    assert.equal(await entry.getAttribute("href"),fb.timeline ? null : fb.url);
    assert.equal(await channels.locator("iframe").count(),0);
    const order=["인스타그램","유튜브","블로그"];
    const urls=order.flatMap(name=>person.channels.filter(c=>c.label===name).map(c=>c.url));
    assert.deepEqual(await links.evaluateAll(nodes=>nodes.map(a=>a.getAttribute("href"))),
      [person.profile,...urls]);
    assert.ok(await links.evaluateAll(nodes=>nodes.every(a=>a.target==="_blank" && a.rel.includes("noreferrer"))));
    assert.ok(await civic.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  };
  assert.equal(await chooser.locator("option").count(),11);
  await chooser.selectOption("조미선");
  await expectChannels(councillors.find(person=>person.name==="조미선"));
  for (const person of leaders) {
    await filter(person.role).click();
    await expectChannels(person);
  }
  await filter("시의회").click();
  assert.equal(await chooser.locator("option").count(),9);
  await channels.getByRole("link",{name:"오산시의회 유튜브"}).waitFor();
  for (const person of councillors) {
    await chooser.selectOption(person.name);
    await expectChannels(person);
  }
  await chooser.selectOption("");
  assert.equal(activityLoads,2);
  assert.ok((await cards.locator("small").allTextContents()).every(s=>s.includes("시의회")));
  assert.equal(await filter("예산 비교").count(),0);
  await filter("주제·지역").click();
  await filter("예산 비교").click();
  await cards.nth(1).waitFor();
  assert.equal(await filter("시의회").getAttribute("aria-pressed"),"true");
  await filter("오산시장").click();
  await filter("교통 비교").click();
  await civic.getByRole("link",{name:/도로 사업 계획/}).waitFor();
  await civic.getByRole("combobox",{name:"원문에서 확인한 관련 동"}).selectOption("금암동");
  assert.ok((await cards.count())>=1);
  await filter("필터 해제").click();
  assert.equal(await filter("전체").getAttribute("aria-pressed"),"true");
  assert.ok(await civic.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.deepEqual(errors,[]);
  console.log("notice and activity filters OK");
} finally {
  await browser.close();
}
