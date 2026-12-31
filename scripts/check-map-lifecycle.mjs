// node scripts/check-map-lifecycle.mjs http://localhost:3416
// MAP_NATURAL_LOOPS=60 adds a continuous interaction phase without forcing GC.
// One tab and one JS heap. WebGL create/delete deltas are explicit API
// ownership counts, not driver memory. Frame times measure CPU submission.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright-core";

const arg = process.argv[2] ?? "3000";
const base = new URL(/^\d+$/.test(arg) ? "http://localhost:" + arg : arg);
assert.ok(["localhost","127.0.0.1","[::1]"].includes(base.hostname), "Local preview only");
const read = file => readFileSync(new URL("../data/" + file, import.meta.url));
const shape = JSON.parse(read("bus_shapes/GGB241318001.json"));
const files = ["terrain.json","buildings.geojson","roads.geojson","water.geojson","landuse.geojson","dong_stats.json","scenario_flood.json"];
const initialTime = Date.parse("2026-12-31T13:00:00+09:00");
const naturalLoops=Number(process.env.MAP_NATURAL_LOOPS??0);
assert.ok(Number.isSafeInteger(naturalLoops) && naturalLoops>=0);
const started=performance.now();
const browser = await chromium.launch({channel:"chrome"});
try {
  const page = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true,
    deviceScaleFactor:2,reducedMotion:"reduce",serviceWorkers:"block",timezoneId:"Asia/Seoul"});
  page.setDefaultTimeout(15000);
  const cdp = await page.context().newCDPSession(page);
  const errors = [], counts = new Map();
  page.on("pageerror", e => errors.push(e.message));
  let now = initialTime;
  await page.route("**/*", route => {
    const url = new URL(route.request().url()), path = url.pathname;
    if (url.origin !== base.origin) return route.abort();
    if (!path.startsWith("/api/")) return route.continue();
    const count = (counts.get(path) ?? 0) + 1;
    counts.set(path,count);
    const file = path.slice("/api/data/".length);
    if (path.startsWith("/api/data/") && files.includes(file)) {
      const raw = read(file);
      return route.fulfill({body:url.searchParams.get("format")==="gzip" ? gzipSync(raw) : raw});
    }
    const stamp = new Date(now - 60000).toISOString();
    const json = value => route.fulfill({json:value});
    if (path==="/api/buses") return json({routes:[{id:shape.id,route_no:shape.route_no,is_village:true,running:0}],
      buses:[],mode:"live",collected_at:stamp});
    if (path==="/api/bus-route") return json(shape);
    if (path==="/api/places") return json({clinics:[],pharmacies:[],libraries:[],others:[]});
    if (path==="/api/feeds") return json({feeds:[{id:"hrfco_water",status:count%2 ? "active" : "needs_key",
      data:{gauge:{code:"1101645",latitude:37.151,longitude:127.071},currentLevel:2.1,observedAt:stamp,stale:false}}]});
    return route.fulfill({status:503,json:{}});
  });
  await page.addInitScript(clock => {
    window.clockMs = clock;
    Date.now = () => window.clockMs;
    const m = window.lifecycle = {refs:[],live:{},created:0,deleted:0,frames:[],lost:0};
    const gl = WebGL2RenderingContext.prototype;
    const wrap = (name, after) => {
      const original = gl[name];
      gl[name] = function(...args) {
        const value = original.apply(this,args);
        if (this.canvas.classList?.contains("map-canvas")) after(args,value);
        return value;
      };
    };
    // Weak references ensure the instrument itself cannot retain GL objects.
    for (const kind of ["Buffer","Texture","Program","Framebuffer","Renderbuffer","VertexArray"]) {
      m.live[kind] = 0;
      const seen = new WeakSet();
      wrap("create"+kind,(_,object) => {
        if (!object) return;
        seen.add(object);
        m.live[kind]++;
        if (kind==="Buffer") m.created++;
      });
      wrap("delete"+kind, args => {
        if (!seen.delete(args[0])) return;
        m.live[kind]--;
        if (kind==="Buffer") m.deleted++;
      });
    }
    // The display pass ends each submission with one full-screen triangle.
    wrap("drawArrays", args => { if (args[2]===3) m.frames.push(performance.now()); });
    document.addEventListener("webglcontextlost", () => m.lost++, true);
  }, initialTime);

  await page.goto(new URL("/map",base).href,{waitUntil:"domcontentloaded"});
  const toggle = page.locator(".map-layer-toggle");
  const center = page.locator(".map-life.community_center").first();
  const select = page.locator(".map-route-select");
  const close = page.locator(".map-detail-head button");
  await center.waitFor();
  const snapshot = async (phase,collect=true) => {
    await page.waitForTimeout(250);
    if (collect) await cdp.send("HeapProfiler.collectGarbage");
    const {nodes,jsEventListeners} = await cdp.send("Memory.getDOMCounters");
    const {usedSize,backingStorageSize} = await cdp.send("Runtime.getHeapUsage");
    const state = await page.evaluate(() => {
      const {live,created,deleted,lost,refs} = window.lifecycle;
      const canvases = document.querySelectorAll("canvas.map-canvas");
      // A detached canvas can still be retained by a module-level listener.
      // Never store a strong reference or return the DOM nodes to Playwright.
      for (const canvas of canvases) {
        if (!refs.some(ref => ref.canvas.deref() === canvas)) {
          refs.push({canvas:new WeakRef(canvas),gl:new WeakRef(canvas.getContext("webgl2"))});
        }
      }
      return {live,created,deleted,lost,canvases:canvases.length,mounts:refs.length,
        retainedCanvas:refs.filter(ref => ref.canvas.deref()).length,
        retainedGL:refs.filter(ref => ref.gl.deref()).length};
    });
    const metrics = {phase,elapsedMs:Math.round(performance.now()-started),nodes,jsEventListeners,heapKiB:Math.round(usedSize/1024),
      backingKiB:Math.round(backingStorageSize/1024),...state};
    console.log(JSON.stringify(metrics));
    assert.equal(state.lost,0);
    return metrics;
  };
  const first = await snapshot("ready",!naturalLoops);
  assert.equal(first.canvases,1);
  assert.ok(first.live.Buffer>0);
  assert.ok(!counts.has("/api/data/scenario_flood.json"));
  const frames = [], cycles = [];
  const natural=[];
  for (let i=1; i<=naturalLoops+7; i++) {
    await center.tap();
    await close.click();
    const layers = ["학교·주민센터","침수 취약 지형 추정"];
    for (const show of [true,false]) {
      await toggle.tap();
      for (const name of layers) await page.getByRole("checkbox",{name,exact:true}).click();
      await toggle.tap();
      if (show) {
        await page.locator(".flood-key:enabled").click();
        await page.getByRole("dialog").getByRole("button",{name:"닫기"}).click();
      }
    }
    await select.selectOption(shape.id);
    await page.locator(".map-detail").filter({hasText:shape.end}).waitFor();
    await close.click();
    await page.waitForTimeout(200);
    await page.evaluate(() => { window.lifecycle.frames.length = 0; });
    const touch = (type,x) => cdp.send("Input.dispatchTouchEvent",{type,touchPoints:x ? [{x,y:433}] : []});
    await touch("touchStart",290);
    for (let j=1; j<=14; j++) await touch("touchMove",290-j*12);
    await touch("touchEnd");
    await page.waitForTimeout(140);
    const gaps = await page.evaluate(() => window.lifecycle.frames.slice(1).map((t,j)=>t-window.lifecycle.frames[j]));
    assert.ok(gaps.length>1,"No drag frames");
    frames.push(...gaps);
    await page.locator(".map-reset").tap();
    await center.waitFor();
    if (i<=naturalLoops) {
      const sample=await snapshot("natural-"+i,false);
      assert.equal(sample.canvases,1);
      if(natural.length) assert.deepEqual(sample.live,natural[0].live,sample.phase);
      natural.push(sample);
    } else {
      cycles.push(await snapshot("loop-"+(i-naturalLoops)));
    }
  }
  frames.sort((a,b)=>a-b);
  console.log("Drag intervals (ms)",{n:frames.length,p50:Math.round(frames[Math.floor(.5*frames.length)]),
    p90:Math.round(frames[Math.floor(.9*frames.length)])});
  for (const file of files) assert.equal(counts.get("/api/data/"+file),1,file);
  assert.equal(counts.get("/api/bus-route"),1);
  const warm = cycles[0];
  for (const sample of cycles.slice(1)) {
    assert.equal(sample.canvases,1);
    assert.deepEqual(sample.live,warm.live,sample.phase);
    // Allow a few transient framework nodes but no accumulating panel trees.
    assert.ok(sample.nodes<=warm.nodes+16 && sample.jsEventListeners<=warm.jsEventListeners+8,sample.phase);
  }
  // Age the real poll cache without advancing animation frames or waiting
  // for a live provider. Every unavailable reading removes the previous mesh.
  const water = [];
  for (let i=1; i<=8; i++) {
    now += 11*60000;
    const fetched = page.waitForResponse(r=>new URL(r.url()).pathname==="/api/feeds");
    await page.evaluate(clock=>{
      window.clockMs=clock;
      document.dispatchEvent(new Event("visibilitychange"));
    },now);
    await fetched;
    await page.waitForTimeout(200);
    water.push(await snapshot("water-"+i));
  }
  // A client-side navigation preserves the instrumented document and
  // verifies teardown with a live gauge still present.
  await page.locator('a[href="/sources"]').first().click();
  await page.locator("canvas.map-canvas").waitFor({state:"detached"});
  const unmounted = await snapshot("unmounted");
  assert.equal(counts.get("/api/feeds"),9);
  assert.equal(unmounted.canvases,0);
  assert.equal(unmounted.live.Buffer,0,"Map buffers were not released on unmount");
  assert.ok(water[0].live.Buffer < warm.live.Buffer,"Water fixture did not remove the gauge");
  for (const [i,sample] of water.entries()) {
    assert.deepEqual(sample.live,i%2 ? warm.live : water[0].live,sample.phase);
  }
  // Exercise real client-side history navigation within this same JS heap.
  // A fresh document or missing instrumentation must not look like a pass.
  let last = unmounted;
  for (let i=2; i<=6; i++) {
    await page.goBack({waitUntil:"commit"});
    await center.waitFor();
    const ready = await snapshot("remount-"+i);
    assert.equal(ready.mounts,i);
    assert.equal(ready.canvases,1);
    assert.ok(ready.live.Buffer>0 && ready.live.Program>0,"No rendered map after back");
    await page.locator('a[href="/sources"]').first().click();
    await page.locator("canvas.map-canvas").waitFor({state:"detached"});
    last = await snapshot("unmount-"+i);
    assert.equal(last.live.Buffer,0);
  }
  // Allow final navigation tasks to drain, then collect once more before
  // inspecting weak references. GL counters alone cannot detect DOM leaks.
  last = await snapshot("settled");
  assert.equal(last.mounts,6);
  assert.equal(last.retainedCanvas,0,"Detached map canvas retained");
  assert.equal(last.retainedGL,0,"Map WebGL2 context retained");
  for (const [kind,value] of Object.entries(last.live)) assert.equal(value,0,kind);
  assert.deepEqual(errors,[]);
  await page.close();
} finally {
  await browser.close();
}
