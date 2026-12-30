import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base = process.argv[2] ?? "http://127.0.0.1:3000";
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-swiftshader"] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto(new URL("/map", base).href, { waitUntil: "domcontentloaded" });
  const marker = page.locator(".home-clay-marker").first();
  await marker.waitFor();
  const image = marker.locator("img");
  await image.evaluate(el => el.decode());
  assert.match(await image.getAttribute("src"), /^\/clay\//);
  const anchor = page.locator('[data-dong="신장2동"]');
  const start = await anchor.evaluate(el => parseFloat(el.style.left));
  for (const surface of ["canvas", "marker"]) {
    const box = await image.boundingBox();
    const x = surface === "canvas" ? 390 : box.x + box.width / 2;
    const y = surface === "canvas" ? 550 : box.y + box.height / 2;
    await page.mouse.move(x, y);
    await page.mouse.down();
    await page.mouse.move(x + 90, y, { steps: 5 });
    await page.waitForFunction(initial =>
      parseFloat(document.querySelector('[data-dong="신장2동"]')?.style.left) > initial + 35, start);
    await page.mouse.move(x, y, { steps: 5 });
    await page.mouse.up();
    await page.waitForFunction(initial =>
      Math.abs(parseFloat(document.querySelector('[data-dong="신장2동"]')?.style.left) - initial) < 2, start);
    assert.equal(await page.locator(".map-detail").count(), 0);
    console.log(surface, "drag OK");
  }
  await marker.click();
  await page.locator(".map-detail").waitFor();
  assert.deepEqual(errors, []);
  console.log("marker click OK");
} finally {
  await browser.close();
}
