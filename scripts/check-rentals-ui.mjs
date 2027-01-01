// node scripts/check-rentals-ui.mjs [http://localhost:3486] [--webkit]
// Set SHOT_DIR to save per-browser, per-width screenshots. Never submits a booking.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, webkit } from "playwright-core";

const args = process.argv.slice(2);
const root = new URL(args.find(arg => !arg.startsWith("--")) ?? "http://localhost:3486");
assert.ok(["localhost", "127.0.0.1"].includes(root.hostname) || root.origin === "https://osan-twin.vercel.app");
const out = process.env.SHOT_DIR;
if (out) await mkdir(out, { recursive: true });
const engine = args.includes("--webkit") ? "webkit" : "chrome";
const browser = engine === "webkit" ? await webkit.launch()
  : await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-swiftshader"] });

const eshare = "https://www.eshare.go.kr/UserPortal/Upv/UprResrcGds/index.do?rsrc_no=";
const room = "https://www.osanedu.go.kr/spc/spc0101/selectApplyDetail.do?lrnSpceSeq=1278";
const directory = "공공시설·물품 대여";

async function check(width) {
  const touch = width < 768;
  const page = await browser.newPage({
    viewport: { width, height: 844 }, hasTouch: touch, reducedMotion: "reduce",
    locale: "ko-KR", timezoneId: "Asia/Seoul", serviceWorkers: "block",
  });
  page.setDefaultTimeout(16000);
  const errors = [], external = [];
  page.on("pageerror", e => errors.push(e.message));
  await page.context().route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== root.origin && /^https?:$/.test(url.protocol)) {
      // The shell also requests Pretendard. Abort it along with all third-party traffic.
      if (url.hostname !== "cdn.jsdelivr.net" || !url.pathname.endsWith("/pretendard.min.css")) {
        external.push(url.hostname);
      }
      return route.abort();
    }
    return route.continue();
  });

  const click = loc => touch ? loc.tap() : loc.click();
  const rentals = page.getByRole("region", { name: directory, exact: true });
  const group = page.getByRole("group", { name: "대여 종류" });
  const heading = title => page.getByRole("heading", { name: title, exact: true });
  const entry = page.getByRole("button", { name: /공구 대여·도서관 대관/ });
  const back = page.locator(".sheet-back").filter({ hasText: "지금 주변" });
  async function snapshot(name) {
    const selector = 'html, .home-sheet, [aria-label="대여 종류"], [aria-label="대여 종류"] button, ' +
      '[aria-label="공공시설·물품 대여"], [aria-label="공공시설·물품 대여"] :is(summary,details,a,p,ul,li)';
    const overflow = await page.locator(selector).evaluateAll(nodes => nodes
      .filter(el => el.clientWidth && el.scrollWidth > el.clientWidth + 1)
      .map(el => [el.tagName, el.className, el.clientWidth, el.scrollWidth]));
    assert.deepEqual(overflow, [], `${engine} ${width}px ${name} 가로 넘침 ${JSON.stringify(overflow)}`);
    if (out) await page.screenshot({ path: `${out}/${engine}-${width}-${name}.png`, animations: "disabled" });
  }
  async function select(name, title) {
    const button = group.getByRole("button", { name });
    await click(button);
    await heading(title).waitFor();
    assert.equal(await button.getAttribute("aria-pressed"), "true");
    assert.equal(await group.locator('[aria-pressed="true"]').count(), 1);
    assert.equal(await rentals.locator("h3").count(), 1);
  }
  async function details(title, number) {
    const place = rentals.locator("details").filter({ has: page.locator("summary strong", { hasText: title }) });
    await click(place.locator("summary"));
    const call = place.getByRole("link", { name: new RegExp(number) });
    await call.waitFor();
    assert.equal(await call.getAttribute("href"), "tel:" + number.replaceAll("-", ""));
    return place;
  }
  async function link(place, name, url) {
    const item = place.getByRole("link", { name });
    await item.scrollIntoViewIfNeeded();
    assert.equal(await item.getAttribute("href"), url);
    assert.equal(await item.getAttribute("target"), "_blank");
    assert.match(await item.getAttribute("rel"), /\bnoopener\b/);
    assert.match(await item.getAttribute("rel"), /\bnoreferrer\b/);
    await item.click({ trial: true }); // Check that the link is reachable, without following it.
  }
  async function stadium(embedded) {
    const place = await details(embedded ? "무료 공구 대여" : "오산종합운동장", "031-371-1895");
    assert.match(await place.innerText(), /교통약자이동지원센터/);
    await link(place, /오산종합운동장 점프스타터.*공유누리 상세/, eshare + "FK12R0923747");
    await snapshot(embedded ? "stadium" : "tools");
  }
  try {
    await page.goto(new URL("#rentals", root).href, { waitUntil: "domcontentloaded" });
    await heading(directory).waitFor();
    assert.equal(await page.evaluate(() => localStorage.getItem("osan-home")), null);
    assert.equal(await group.getByRole("button").count(), 3);
    await heading("무료 공구 대여").waitFor();
    await stadium(false);

    await select(/도서관 공간/, "도서관 공간 대관");
    const library = await details("소리울도서관", "031-8036-6674");
    await link(library, /소리울도서관 두드림홀.*5~20명.*교육포털 신청/, room);
    await snapshot("library");

    await select(/측정기/, "무료 건강 측정기 이용");
    const device = await details("국민건강보험공단 오산지사", "031-831-0812");
    await link(device, /오산지사 혈압측정기/, eshare + "GD25N1950358");
    await link(device, /오산지사 스트레스측정기/, eshare + "GD25N2814910");
    await snapshot("device");
    await click(page.locator(".home-sheet .sheet-close"));
    await page.locator(".home-save").waitFor();
    assert.equal(new URL(page.url()).hash, "");

    await page.evaluate(() => localStorage.setItem("osan-home", JSON.stringify({
      name: "우리집", lat: 37.159429, lon: 127.076737, dong: "중앙동", address: "경기도 오산시",
    })));
    await page.reload({ waitUntil: "domcontentloaded" });
    await click(page.getByRole("button", { name: "지금 주변", exact: true }));
    await click(entry);
    await heading(directory).waitFor();
    assert.equal(new URL(page.url()).hash, "#rentals");
    await snapshot("home");
    await click(back);
    await entry.waitFor();
    assert.equal(new URL(page.url()).hash, "");
    await click(entry);
    await heading(directory).waitFor();
    await page.goBack();
    await entry.waitFor();
    assert.equal(new URL(page.url()).hash, "");

    await page.goto(new URL("?rentals-site#site-osan-stadium", root).href, { waitUntil: "domcontentloaded" });
    await page.locator(".site-panel").getByRole("heading", { name: "오산종합운동장" }).waitFor();
    await stadium(true);
    await page.goBack();
    await page.locator(".site-panel").waitFor({ state: "hidden" });
    assert.equal(new URL(page.url()).hash, "");
    assert.deepEqual(errors, []);
    assert.deepEqual(external, []);
    console.log(`PASS ${engine} ${width}px: #rentals, 도서관, 측정기, 지금 주변, 종합운동장, 뒤로가기`);
  } catch (error) {
    console.error(engine, width, page.url(), errors, external);
    throw error;
  } finally {
    await page.close();
  }
}

try {
  for (const width of [320, 390, 1280]) await check(width);
} finally {
  await browser.close();
}
