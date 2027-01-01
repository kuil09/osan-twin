// node scripts/check-camera-link.mjs http://localhost:3000
// Exercise the public links and browser history with local player and API fixtures.
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";
import cameras from "../src/lib/map/traffic-cameras.json" with {type:"json"};
const base=new URL(process.argv[2]||"http://localhost:3000").origin;
const out=process.env.SHOT_DIR;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const points=cameras.items;
assert.equal(new Set(points.map(p=>p.slug)).size,points.length);
assert.ok(points.every(p=>/^[a-z]+(?:-[a-z0-9]+)*$/.test(p.slug)));
try{
  for(const width of [320,390,1280]){
    const saved=width===390;
    const page=await browser.newPage({storageState:{cookies:[],origins:[]},reducedMotion:"reduce",serviceWorkers:"block",
      timezoneId:"Asia/Seoul",isMobile:width<800,hasTouch:width<800,viewport:{width,height:width===320?568:844}});
    const errors=[],frames=[],media=[],nearby=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(15000);
    const sheet=page.locator(".detail-sheet");
    const viewer=page.locator(".camera-viewport");
    const pointsList=sheet.locator(".camera-list");
    const selection=sheet.locator(".camera-choice");
    const snap=async key=>{if(out)await page.screenshot({path:out+"/"+width+"-"+key+".png",animations:"disabled"})};
    await page.route("**/*",r=>{
      const u=new URL(r.request().url());
      if(u.origin==="https://mylink.kr"){
        frames.push(u.pathname);
        return r.fulfill({contentType:"text/html; charset=utf-8",body:"<main>지점 재생 테스트</main>"});
      }
      if(u.origin==="https://gits.gg.go.kr")errors.push("예전 검색 페이지 요청");
      if(u.origin!==base)return r.abort();
      if(u.pathname==="/api/nearby")nearby.push(u.pathname);
      if(u.pathname==="/api/cameras"&&u.search)media.push(u.search);
      if(u.pathname.startsWith("/api/")&&!u.pathname.startsWith("/api/data/"))return r.fulfill({status:503,json:{}});
      return r.continue();
    });
    if(saved)await page.addInitScript(()=>localStorage.setItem("osan-home",JSON.stringify(
      {lat:37.1498,lon:127.0772,dong:"중앙동",name:"오산시청",address:"경기도 오산시 성호대로 141"})));
    const expectPoint=async item=>{
      await selection.getByText(item.name,{exact:true}).waitFor();
      assert.equal(page.url(),base+"/#cctv/"+item.slug);
      const frame=viewer.locator("iframe");
      assert.equal(await frame.count(),1);
      assert.equal(await frame.getAttribute("src"),"https://mylink.kr/cctv/"+item.viewerId+
        (item.id===1208?"#cctv-gits-17358":"#cctv-hls-video"));
      assert.equal(await frame.getAttribute("referrerpolicy"),"no-referrer");
      assert.match(await frame.getAttribute("allow"),/autoplay/);
      assert.equal(await sheet.locator(".camera-guide,.camera-near,.camera-open,video").count(),0);
      assert.equal(await pointsList.locator('button[aria-pressed="true"] b').innerText(),item.name);
      assert.ok(await sheet.evaluate(n=>n.scrollWidth<=n.clientWidth+1));
    };
    const expectMarker=async item=>{
      const label=item.name+" CCTV";
      const button=page.getByRole("button",{name:label,exact:true});
      await button.waitFor({timeout:8500});
      await page.waitForFunction(text=> {
        const b=Array.from(document.querySelectorAll(".map-labels button,.home-clay-marker")).find(el=>(el.getAttribute("aria-label")||el.textContent)===text);
        if(!b)return false;
        const r=b.getBoundingClientRect();
        return r.width>0 && b.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      },label,{timeout:4200});
    };
    try{
      await page.goto(base+"/#cctv/osan-ic",{waitUntil:"domcontentloaded"});
      const first=points.find(p=>p.slug==="osan-ic"),north=points.find(p=>p.slug==="north-osan-ic");
      await expectPoint(first);
      await page.locator("canvas.map-canvas").waitFor();
      await page.locator(".map-status").waitFor({state:"hidden"});
      await expectMarker(first);
      await snap("first");
      const level=await page.evaluate(()=>history.length);
      // A marker can be in the DOM while the video intercepts every tap.
      // Move both ways without the list, force-clicking or manually panning.
      const adjacent=points.find(p=>p.slug==="osan");
      for(const item of [adjacent,first]){
        await expectMarker(item);
        const marker=page.getByRole("button",{name:item.name+" CCTV",exact:true});
        const rect=await marker.boundingBox();
        assert.ok(rect.height>=44,"손가락으로 누를 수 있는 지도 지점");
        if (width<800) await marker.tap();
        else await marker.click();
        await expectPoint(item);
        assert.equal(await viewer.locator("iframe").count(),1);
      }
      for(const item of points){
        await pointsList.getByText(item.name,{exact:true}).click();
        await expectPoint(item);
        await expectMarker(item);
        if(item.slug==="seo-osan-jc")await snap("west");
      }
      assert.equal(await page.evaluate(()=>history.length),level);
      await page.reload({waitUntil:"domcontentloaded"});
      await expectPoint(north);
      await expectMarker(north);
      await snap("north");
      assert.match(await selection.innerText(),/신장2동.*경기고속도로/);
      if(!saved)assert.equal(nearby.length,0);
      assert.equal(await page.locator(".camera-open,dialog.camera-dialog").count(),0);
      await viewer.frameLocator("iframe").getByText("지점 재생 테스트").waitFor();
      assert.equal(await viewer.locator("iframe").count(),1);
      assert.ok(frames.length>0);
      await page.goBack();
      await sheet.waitFor({state:"hidden"});
      await viewer.waitFor({state:"detached"});
      assert.equal(page.url(),base+"/");
      await page.goForward();
      await expectPoint(north);
      await sheet.locator(".sheet-close").click();
      await sheet.waitFor({state:"hidden"});
      await page.goto(base+"/#cctv/retired-point",{waitUntil:"domcontentloaded"});
      await selection.getByText("오산",{exact:true}).waitFor();
      assert.equal(page.url(),base+"/#cctv");
      assert.equal(await pointsList.locator('button[aria-pressed="true"]').count(),0);
      assert.equal(await page.evaluate(()=>!!localStorage.getItem("osan-home")),saved);
      assert.deepEqual(errors,[]);
      assert.ok(frames.every(path=>points.some(point=>path==="/cctv/"+point.viewerId)));
      assert.equal(await viewer.locator("iframe").count(),0);
      assert.deepEqual(media,[]);
      console.log(width,saved?"집 등록":"미등록",points.length,"개 지점 · 새로고침 · 영상 닫기 · 뒤로/앞으로 · 폐기 주소 OK");
    }catch(e){
      await snap("failed");
      console.log(width,page.url(),errors,frames,media.length,nearby.length);
      throw e;
    }finally{await page.close()}
  }
}finally{await browser.close()}
