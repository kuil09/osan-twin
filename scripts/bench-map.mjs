import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const port = Number(process.argv[2] ?? 3000);
const runs = Number(process.argv[3] ?? 4);
assert(Number.isInteger(runs) && runs > 0);
const browser = await chromium.launch({ channel: "chrome", args: ["--enable-unsafe-swiftshader"] });
try {
  for (let run = 1; run <= runs; run++) {
    for (const path of ["/", "/map"]) {
      const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.addInitScript(() => {
        window.longTasks = [];
        new PerformanceObserver(list => {
          for (const task of list.getEntries()) window.longTasks.push(Math.round(task.duration));
        }).observe({ type: "longtask", buffered: true });
      });
      await page.goto(`http://127.0.0.1:${port}${path}`, { waitUntil: "domcontentloaded" });
      await page.waitForSelector("canvas");
      await page.waitForFunction(() =>
        !document.querySelector(".map-status") && document.querySelector(".map-labels")?.children.length > 0);
      const metrics = await page.evaluate(() => {
        const files = performance.getEntriesByType("resource").filter(r => r.name.includes("/api/data/"));
        return {
          readyMs: Math.round(performance.now()),
          maxTaskMs: Math.max(0, ...window.longTasks),
          requests: files.length,
          encodedBytes: files.reduce((sum, r) => sum + r.encodedBodySize, 0),
          deferred: files.filter(r => /facilities\.geojson|city_stats\.json|scenario_flood\.json/.test(r.name)).length,
        };
      });
      console.log(JSON.stringify({ run, path, ...metrics }));
      assert.deepEqual(errors, []);
      assert.equal(metrics.deferred, 0, "숨겨진 레이어가 초기 로딩에 포함됐습니다.");
      await page.close();
    }
  }
} finally {
  await browser.close();
}
