// SHOT_DIR=/tmp/... node scripts/check-usage-dashboard.mjs [--webkit]
// Synthetic aggregates only. The dashboard must work without an origin or network.
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, webkit } from "playwright-core";

const engine = process.argv.includes("--webkit") ? "webkit" : "chrome";
const dir = process.env.SHOT_DIR;
if (dir) await mkdir(dir, {recursive:true});
const template = await readFile(new URL("../tools/usage/dashboard.html",import.meta.url),"utf8");
const logo = await readFile(new URL("../public/clay/osan-twin.png",import.meta.url),"base64");
for (const token of ["@@CLAY@@","@@DATA@@"]) assert.equal(template.split(token).length,2);
assert.ok(template.includes("const data=@@DATA@@;"));
assert.ok(template.includes("default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:"));

const today="2027-01-02", generatedAt="2027-01-02T03:18:00Z";
const date=ago=>new Date(Date.parse(today+"T00:00:00Z")-ago*86400000).toISOString().slice(0,10);
const row=(ago,feature,total)=>({day:date(ago),feature,total});
const totals = {
  map:128,bus:237,traffic:145,news:189,today:109,apply:87,changes:62,cameras:51,station:143,
  officials:14,pay:34,jobs:63,services:72,benefits:49,schools:94,rentals:31,videos:28,pins:57,
  day_first:185,day_back:215,view2:600,sec10:495,sec60:240,
  from_direct:257,from_social:105,from_search:162,from_share:41,from_other:17,from_self:18,
  share_open:94,share_used:54,route_open:115,route_go:81,
};
const daily=[124,169,141,187,213,178,86], rows=[];
let running=0;
daily.forEach((views,i)=>{
  rows.push(row(6-i,"pageview",views));
  const split=(value,n)=>Math.floor(n*value/1098);
  for(const [key,n] of Object.entries(totals)) rows.push(row(6-i,key,split(running+views,n)-split(running,n)));
  running+=views;
});
for(let i=7;i<90;i++) rows.push(row(i,"pageview",100+(7*i)%109));
const errors=[];
const browser=engine==="webkit" ? await webkit.launch() : await chromium.launch({channel:"chrome"});
try {
  const context=await browser.newContext({offline:true,timezoneId:"America/Los_Angeles",serviceWorkers:"block"});
  await context.route("**/*",route=>{errors.push("Unexpected request"); return route.abort()});
  const page=await context.newPage();
  page.setDefaultTimeout(3000);
  page.on("pageerror",error=>errors.push(error.message));
  page.on("console",msg=>{if(msg.type()==="error") errors.push(msg.text())});
  const text=selector=>page.locator(selector).innerText();
  const load=async data=>{
    const json=JSON.stringify({generatedAt,today,rows:data}).replaceAll("<","\\u003c");
    await page.goto("about:blank");
    await page.setContent(template.replace("@@CLAY@@",logo).replace("@@DATA@@",()=>json));
    await page.locator("#plot svg").waitFor();
    assert.ok(await page.locator("header img").evaluate(img=>img.complete && img.naturalWidth>0));
  };
  const layout=async()=>{
    const clipped=await page.evaluate(()=>Array.from(document.querySelectorAll("main,body,header,.card,.ranks li,.sources li,.period,.readout,.stats strong"))
      .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.tagName+"."+el.className));
    assert.deepEqual(clipped,[],"Horizontal overflow");
  };
  const choose=async n=>{
    const target=page.locator('button[value="'+n+'"]');
    await target.click();
    assert.equal(await target.getAttribute("aria-pressed"),"true");
    assert.equal(await page.locator('button[aria-pressed="true"]').count(),1);
    assert.equal(await page.locator("#daily tr").count(),n);
    await layout();
  };
  for(const width of [320,1280]){
    await page.setViewportSize({width,height:840});
    await load(rows);
    await layout();
    assert.match(await text("#generated"),/2027.01.02 12:18/);
    assert.match(await text("#dates"),/2026.12.27.*2027.01.02/);
    assert.equal(await text("#stats strong >> nth=0"),"1,098");
    assert.match(await text("#stats"),/앱 열기[\s\S]*53\.8%[\s\S]*400회 기준/);
    assert.match(await text("#rankTitle"),/기본 기능 이용 순위/);
    assert.match(await text("#origins"),/직접·출처 없음/);
    assert.match(await text("#core li:first-child"),/버스\s*237/);
    assert.equal(await page.locator("#extras li").count(),9);
    assert.ok((await page.locator("#metric").boundingBox()).height>=40);
    assert.match(await text("#depth"),/82.5%[\s\S]+40%/);
    assert.match(await text("#origins"),/42.8%/);
    assert.match(await text("#actions"),/57.4%[\s\S]+70.4%/);
    if(dir) await page.screenshot({path:join(dir,engine+"-"+width+".png"),fullPage:true});
    const chart=page.getByRole("slider");
    await chart.press("Home");
    assert.match(await text("#readout"),/124건/);
    await chart.press("ArrowRight");
    assert.match(await text("#readout"),/169건/);
    await chart.press("End");
    assert.match(await text("#readout"),/오늘[\s\S]*86건/);
    await choose(1);
    assert.equal(await text("#stats strong >> nth=0"),"86");
    await choose(30);
    await choose(90);
    await page.locator("#metric").selectOption("from_share");
    assert.match(await text("#coverage"),/확장 · 7일 기록 · 41건/);
    await page.locator("summary").click();
    await layout();
    await choose(7);
  }
  await page.setViewportSize({width:320,height:760});
  await load([row(0,"pageview",0),row(2,"pageview",8),row(7,"pageview",100),row(-1,"pageview",999)]);
  assert.match(await text("#coverage"),/2일 기록 · 8건/);
  assert.ok(await page.locator("#waiting").isVisible());
  assert.ok(await page.locator("#extended").isHidden());
  assert.match(await text("#readout"),/0건/);
  await page.getByRole("slider").press("ArrowLeft");
  assert.match(await text("#readout"),/기록 없음/);
  await layout();
  await load([]);
  assert.equal(await text("#stats strong >> nth=0"),"—");
  assert.match(await text("#coverage"),/자료 없음/);
  await load(["share_open","share_used","route_open","route_go","view2","day_first","bus","station"].map(
    (key,i)=>row(0,key,[2,3,0,1,6,4,123456789,123456789][i])));
  assert.match(await text("#warning"),/100%.*기간/);
  assert.match(await text("#actions article:first-child"),/150%/);
  assert.match(await text("#actions article:last-child"),/자료 없음/);
  assert.match(await text("#depth"),/10초 도달\s*0%/);
  assert.match(await text("#stats"),/공동 1위 2개/);
  assert.equal(await text("#stats article:last-child strong"),"0%");
  await layout();
  assert.deepEqual(errors,[]);
  console.log(engine+" dashboard ok · 320/1280px · 1/7/30/90 days · empty, sparse, zero, conversion boundaries · 0 external requests");
} finally {
  await browser.close();
}
