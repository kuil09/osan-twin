// node scripts/check-osaek-pay.mjs http://localhost:3000 [--webkit]
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { chromium, webkit } from "playwright-core";

const base = new URL(process.argv[2] || "http://localhost:3000");
const { checkedOn } = JSON.parse(readFileSync(new URL("../src/lib/osaek-pay-data.json", import.meta.url), "utf8"));
const browser = process.argv.includes("--webkit") ? await webkit.launch() :
  await chromium.launch({channel:"chrome", args:["--enable-unsafe-swiftshader"]});
try {
  const page = await browser.newPage({viewport:{width:375,height:745}, hasTouch:true,
    locale:"ko-KR", timezoneId:"Asia/Seoul", reducedMotion:"reduce", serviceWorkers:"block"});
  page.setDefaultTimeout(25000);
  const errors = [], leaked = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.hostname === "www.osan.go.kr" && url.pathname.startsWith("/money/") ||
        url.pathname.includes("RegionMnyFacltStus") || url.pathname.includes("osaek-pay-data.json"))
      leaked.push(url.pathname);
    return url.origin === base.origin ? route.continue() : route.abort();
  });
  await page.route(/\/api\/(arrivals|buses|live|traffic|its|water|feeds)(\?|$)/,
    route => route.fulfill({status:503,body:"{}"}));
  await page.addInitScript(() => localStorage.setItem("osan-home", JSON.stringify({
    name:"공개 위치", lat:37.134397, lon:127.072197, dong:"대원1동", address:"경기대로 107",
  })));

  const badge = page.getByRole("link", {name:/오색전 가맹점/});
  const check = async (panel, name) => {
    await panel.getByRole("heading", {name, exact:true}).waitFor();
    const link = panel.getByRole("link", {name:new RegExp("^" + name + " 오색전 가맹점")});
    await link.waitFor();
    assert.equal(await badge.count(), 1);
    const href = new URL(await link.getAttribute("href"));
    assert.equal(href.origin + href.pathname,"https://www.osan.go.kr/money/front/member/search.do");
    assert.equal(href.searchParams.get("keyword"),name);
    assert.equal(await link.getAttribute("target"),"_blank");
    assert.equal(await link.locator("time").getAttribute("datetime"),checkedOn);
    assert.doesNotMatch(await link.innerText(),/온누리|실시간|미확인|결제 가능/);
    assert.ok(await link.evaluate(el=>el.scrollWidth <= el.clientWidth + 1 &&
      el.getBoundingClientRect().left >= 0 && el.getBoundingClientRect().right <= innerWidth + 1));
    assert.equal(await page.locator(".map-labels").getByText("오색전 가맹점").count(),0);
  };

  // One Onnuri building with both a matching merchant and a different shop.
  await page.goto(new URL("/market/osaek#성호새싹길-3",base).href,{waitUntil:"domcontentloaded"});
  const directory = page.locator('[aria-label="선택한 구역 안내"]');
  const marketView = async shop => {
    await directory.getByRole("heading",{name:shop || "성호새싹길 3",exact:true}).waitFor();
    assert.equal(decodeURIComponent(new URL(page.url()).hash),"#성호새싹길-3" + (shop ? "/" + shop : ""));
    assert.match(await directory.innerText(),/온누리 가맹점/);
    if (shop === "소문난국") await check(directory,shop);
    else assert.equal(await badge.count(),0);
  };
  await marketView();
  await directory.getByRole("button",{name:/소문난국/}).click();
  await marketView("소문난국");
  await directory.getByRole("button",{name:/꾸움빵집/}).click();
  await marketView("꾸움빵집");
  // Selecting a neighbour replaces the tenant, keeping the building as parent.
  await page.goBack();
  await marketView();
  await page.goForward();
  await marketView("꾸움빵집");
  await directory.getByRole("button",{name:/소문난국/}).click();
  await marketView("소문난국");
  await page.goBack();
  await marketView();
  await page.goForward();
  await marketView("소문난국");

  await page.goto(base.href,{waitUntil:"domcontentloaded"});
  const nearby = page.getByRole("button",{name:"지금 주변",exact:true});
  await nearby.click();
  const shops = page.locator(".shop-list");
  await shops.locator("summary").click();
  await shops.locator(".health-row").filter({hasText:"동부삼환세탁소"}).click();
  const detail = page.locator(".place-details");
  await check(detail,"동부삼환세탁소");
  await page.goBack();
  await page.getByRole("button",{name:"집 근처 병의원·약국 운영시간",exact:true}).click();
  await page.locator(".health-row").filter({hasText:"해독한의원"}).click();
  await check(detail,"해독한의원");
  await page.goto(new URL("/#site-vet-osan",base).href,{waitUntil:"domcontentloaded"});
  await check(page.locator(".site-panel"),"오산동물병원");
  assert.deepEqual(leaked, []);
  assert.deepEqual(errors, []);
  console.log("오색전 · 같은 건물 점포 전환, 뒤로가기, 동네 가게, 병의원, 동물병원, 외부 자동 조회 없음 OK");
} finally {
  await browser.close();
}
