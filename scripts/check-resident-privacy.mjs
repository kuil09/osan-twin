// node scripts/check-resident-privacy.mjs http://localhost:3353
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { gunzipSync } from "node:zlib";
import { chromium } from "playwright-core";

const base = process.argv[2] || "http://localhost:3353";
const out = process.env.SHOT_DIR;
const local = ["localhost","127.0.0.1"].includes(new URL(base).hostname);
if (out) await mkdir(out,{recursive:true});
const home = {name:"우리집",address:"경기도 오산시",dong:"중앙동",lat:37.159429,lon:127.076737};
const browser = await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try {
  const page = await browser.newPage({viewport:{width:320,height:800},timezoneId:"Asia/Seoul",reducedMotion:"reduce"});
  page.setDefaultTimeout(20000);
  const errors=[], actions=[], coordinates=[], publications=[];
  page.on("pageerror",error=>errors.push(error.message));
  page.on("request",r=>{
    const url = new URL(r.url());
    if (url.pathname === "/api/usage") actions.push(r);
    if (["/api/nearby","/api/neighborhood"].includes(url.pathname)) coordinates.push(r);
    if (/(googletagmanager|google-analytics|doubleclick|googlesyndication)/.test(url.hostname)) publications.push(url.hostname);
  });
  // Exercise real server aggregation only on a local build.
  if (!local) await page.route("**/api/usage",route=>route.fulfill({status:204}));
  await page.addInitScript(value=>{
    if(!sessionStorage.getItem("demo-seeded")){
      localStorage.setItem("osan-home",JSON.stringify(value));
      sessionStorage.setItem("demo-seeded","yes");
    }
  },home);
  const shot=async name=>{
    if(out) await page.screenshot({path:out+"/"+name+".png",animations:"disabled"});
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  };
  await page.goto(base,{waitUntil:"domcontentloaded"});
  await page.locator(".home-clay-marker.home").waitFor();
  await page.locator(".osm-credit").waitFor();
  await page.getByRole("button",{name:"생활편의",exact:true}).click();
  await page.locator("summary").filter({hasText:"가까운 생활시설"}).first().click();
  await page.locator(".parking-free").first().waitFor();
  assert.equal(actions.length,0);
  for (const r of coordinates) {
    assert.equal(new URL(r.url()).search,"");
    assert.equal(r.method(),"POST");
    const body=new URLSearchParams(r.postData());
    assert.deepEqual([...body.keys()].sort(),["lat","lon"]);
    assert.ok(!r.headers().referer);
  }
  assert.equal(new Set(coordinates.map(r=>r.url())).size,2);
  await page.locator(".sheet-close").click();
  await page.getByRole("link",{name:"출처",exact:true}).click();
  await page.locator(".source-navlinks").waitFor();
  await shot("sources");
  await page.locator(".source-navlinks a[href='#map-data']").click();
  const files=page.locator("#map-data a[download]");
  assert.equal(await files.count(),7);
  assert.equal(await files.filter({hasText:"지도 시설 위치"}).getAttribute("href"),"/api/data/facilities.geojson?view=map");
  const medicalSource=page.locator("#facility-districts a[href='https://www.data.go.kr/data/15051059/fileData.do']");
  assert.equal(await medicalSource.innerText(),"전국 병의원 및 약국 현황");
  for (const query of ["","?view=map"]) {
    const url=base+"/api/data/facilities.geojson"+query;
    const file=await (await page.request.get(url)).json();
    assert.ok(file.features.some(f=>f.properties.ds?.startsWith("osm_")));
    assert.match(file._license.attribution,/OpenStreetMap/);
    assert.match(file._license.notice,/matched_osm/);
    assert.match(file._license.attribution,/건강보험심사평가원 전국 병의원 및 약국 현황 2026-09-30/);
    assert.match(file._license.notice,/source_id 15051059.+공공누리 제1유형/);
    assert.equal(file.features.filter(f=>f.properties.source_id==="15051059").length,370);
    assert.equal(file.features.filter(f=>f.properties.source_id==="15013115").length,query ? 0 : 24);
    assert.equal(file._license.notice.includes("source_id 15013115"),!query);
    const archive=await page.request.get(url+(query?"&":"?")+"format=gzip");
    assert.deepEqual(JSON.parse(gunzipSync(await archive.body()).toString()),file);
  }
  const flood=await (await page.request.get(base+"/api/data/scenario_flood.json")).json();
  assert.match(flood._license.attribution,/Open-Meteo/);
  await page.locator("#live-data summary").click();
  await page.locator('#live-data a[href="https://www.data.go.kr/data/15000576/openapi.do"]').waitFor();
  await page.locator('#live-data a[href="https://www.data.go.kr/data/15040466/openapi.do"]').waitFor();
  await shot("live-data");
  const data=await page.request.get(base+"/api/data/dong_stats.json?view=map");
  assert.match((await data.json())._license.attribution,/SGIS/);
  const gz=await page.request.get(base+"/api/data/dong_stats.json?view=map&format=gzip");
  assert.deepEqual(JSON.parse(gunzipSync(await gz.body()).toString()),await data.json());
  await page.locator(".source-navlinks a[href='#privacy']").click();
  const box=page.getByRole("checkbox",{name:/기본 이용 통계/});
  assert.equal(await box.count(),1);
  assert.equal(await box.isChecked(),false);
  await box.check();
  const extra=page.getByRole("checkbox",{name:/방문·활용 통계/});
  assert.equal(await extra.isChecked(),false);
  await page.getByText(/이용 통계에 동의했습니다/).waitFor();
  await shot("privacy");
  await page.getByRole("link",{name:"집으로",exact:true}).click();
  const request=page.waitForResponse(r=>r.url()===base+"/api/usage"&&r.request().postData()==="news");
  await page.getByRole("button",{name:"일정·공지",exact:true}).click();
  assert.equal((await request).status(),204);
  for(const r of actions) {
    const h=await r.allHeaders();
    assert.equal(h.cookie,undefined);
    assert.ok(!h.referer);
    assert.match(r.postData(),/^(news|pageview|map)$/);
    assert.equal(new URL(r.url()).search,"");
  }
  await page.getByRole("link",{name:"출처",exact:true}).click();
  await box.uncheck();
  await extra.waitFor({state:"detached"});
  await page.getByText(/통계 동의를 철회했습니다/).waitFor();
  const before=actions.length;
  await page.getByText("집 위치 저장과 삭제").click();
  await page.getByRole("button",{name:"이 기기의 집 위치 삭제"}).click();
  await page.getByRole("button",{name:"취소"}).click();
  assert.ok(await page.evaluate(()=>localStorage.getItem("osan-home")));
  await page.getByRole("button",{name:"이 기기의 집 위치 삭제"}).click();
  await page.getByRole("button",{name:"집 위치 지우기"}).click();
  await page.getByRole("link",{name:"집으로",exact:true}).click();
  await page.locator(".register-sheet").waitFor();
  assert.equal(await page.evaluate(()=>localStorage.getItem("osan-home")),null);
  assert.equal(actions.length,before);
  await page.goto(base+"/map",{waitUntil:"domcontentloaded"});
  await page.locator(".osm-credit").waitFor();
  assert.equal(await page.locator(".osm-credit").getAttribute("href"),"https://www.openstreetmap.org/copyright");
  await shot("map-attribution");
  assert.deepEqual(publications,[]);
  assert.deepEqual(errors,[]);
  console.log("Sources, licenses, opt-in, anonymous submission, withdrawal, deletion and 320px OK",local?"local POST":"production with stats intercepted");
} catch(e) {
  if(out) await browser.contexts()[0]?.pages()[0]?.screenshot({path:out+"/privacy-fail.png"});
  throw e;
} finally {
  await browser.close();
}
