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
    const errors=[],frames=[],media=[],nearby=[],lookups=[];
    const releaseFirst=Promise.withResolvers();
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(15000);
    const sheet=page.locator(".detail-sheet");
    const viewer=page.locator(".camera-viewport");
    const pointsList=sheet.locator(".camera-list");
    const selection=sheet.locator(".camera-choice");
    const snap=async key=>{if(out)await page.screenshot({path:out+"/"+width+"-"+key+".png",animations:"disabled"})};
    await page.route("**/*",async r=>{
      const u=new URL(r.request().url());
      if(u.origin==="https://mylink.kr"){
        frames.push(u.pathname);
        if(frames.length===1) await releaseFirst.promise;
        const anchor=/^\/cctv\/1735[89]$/.test(u.pathname)?"cctv-gits-"+u.pathname.split("/").pop():"cctv-hls-video";
        const aspect=points.find(p=>u.pathname==="/cctv/"+p.viewerId)?.aspect==="3:2"?"3/2":"16/9";
        return r.fulfill({contentType:"text/html; charset=utf-8",body:`<!doctype html>
          <style>body{margin:0 16px}header{height:410px}main{aspect-ratio:${aspect}}
          footer{position:fixed;bottom:0;height:54px;inset-inline:0}aside{height:550px}</style>
          <header></header><main id="${anchor}">지점 재생 테스트</main><aside></aside><footer></footer>`});

      }
      if(u.origin==="https://gits.gg.go.kr")errors.push("예전 검색 페이지 요청");
      if(u.origin!==base)return r.abort();
      if(u.pathname==="/api/nearby")nearby.push(u.pathname);
      if(u.pathname==="/api/cameras"&&u.search) {
        if (u.searchParams.has("point")) lookups.push(u.searchParams.get("point"));
        else media.push(u.search);
      }
      if(u.pathname.startsWith("/api/")&&!u.pathname.startsWith("/api/data/"))return r.fulfill({status:503,json:{}});
      return r.continue();
    });
    if(saved)await page.addInitScript(()=>localStorage.setItem("osan-home",JSON.stringify(
      {lat:37.1498,lon:127.0772,dong:"중앙동",name:"오산시청",address:"경기도 오산시 성호대로 141"})));
    const expectPoint=async item=>{
      await selection.getByText(item.name,{exact:true}).waitFor();
      assert.equal(page.url(),base+"/#cctv/"+item.slug);
      const frame=viewer.locator("iframe");
      await viewer.locator("iframe[src]").waitFor();
      assert.equal(await frame.count(),1);
      assert.equal(await frame.getAttribute("src"),"https://mylink.kr/cctv/"+item.viewerId+
        (item.road==="시내 교차로"?"#cctv-gits-"+item.viewerId:"#cctv-hls-video"));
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
    // Force the zero-height load race that skips the external video anchor
    // on Chrome. The empty panel may be mounted, but must not navigate yet.
    if (saved) await page.addInitScript(()=>{
      if (window !== window.top || sessionStorage.getItem("sized")) return;
      sessionStorage.setItem("sized","1");
      const style=document.createElement("style");
      style.id="hold-frame";
      style.textContent=".camera-viewport iframe{height:0!important}";
      if (document.documentElement) document.documentElement.append(style);
      else document.addEventListener("readystatechange",()=>document.documentElement.append(style),{once:true});
    });
    try{
      await page.goto(base+"/#cctv/osan-ic",{waitUntil:"domcontentloaded"});
      if (saved) {
        await viewer.locator("iframe").waitFor({state:"attached"});
        await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
        assert.equal(await viewer.locator("iframe").evaluate(f=>f.clientHeight),0);
        assert.equal(await viewer.locator("iframe").getAttribute("src"),null);
        assert.deepEqual(frames,[]);
        await page.locator("#hold-frame").evaluate(s=>s.remove());
      }
      const first=points.find(p=>p.slug==="osan-ic"),north=points.find(p=>p.slug==="north-osan-ic");
      await expectPoint(first);
      await sheet.getByRole("status").filter({hasText:"오산IC 영상 연결 중"}).waitFor();
      releaseFirst.resolve();
      const fullPicture=async()=>{
        await viewer.locator(".camera-connecting").waitFor({state:"detached"});
        const picture=page.frameLocator(".camera-viewport iframe").locator("main");
        await picture.waitFor();
        await page.waitForFunction(()=>{
          const viewport=document.querySelector(".camera-viewport");
          return viewport?.getAttribute("aria-busy")==="false" && viewport.scrollTop===0;
        });
        // In Chromium the child's load event can precede the fragment
        // scroll by a frame. Assert its final bounds after the anchor lands.
        await picture.evaluate(el=>new Promise((resolve,reject)=>{
          const deadline=performance.now()+1500;
          const check=()=>{
            if(Math.abs(el.getBoundingClientRect().top)<=1)return resolve();
            if(performance.now()>=deadline)return reject(new Error("영상 위치로 이동하지 않음"));
            requestAnimationFrame(check);
          };
          check();
        }));
        const box=await picture.boundingBox(),slot=await viewer.boundingBox();
        assert.ok(box.y>=slot.y-1 && box.y+box.height<=slot.y+slot.height+1,JSON.stringify({box,slot}));
        assert.ok(box.y>=0 && box.y+box.height<=page.viewportSize().height+1);
        assert.ok(await picture.evaluate(el=>{
          const r=el.getBoundingClientRect();
          return document.elementFromPoint(r.left+5,r.bottom-3)===el;
        }),"영상 하단이 가려짐");
      };
      await fullPicture();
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
        await fullPicture();
        if (width<800 && item===adjacent) {
          const portrait=page.viewportSize(), count=frames.length;
          for(const size of [{width:portrait.height,height:portrait.width},portrait]){
            await page.setViewportSize(size);
            await page.waitForFunction(horizontal=>{
              const panel=document.querySelector(".detail-sheet").getBoundingClientRect();
              return horizontal ? panel.x>0 : panel.x===0;
            },size.width>size.height);
            await expectMarker(first);
            await expectMarker(adjacent);
            await fullPicture();
            assert.equal(frames.length,count,"회전할 때 재생 중인 영상 연결을 유지한다");
          }
        }
      }
      await page.evaluate(()=>{
        Object.defineProperty(document,"hidden",{value:true,configurable:true});
        document.dispatchEvent(new Event("visibilitychange"));
        delete document.hidden;
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await viewer.waitFor({state:"detached"});
      await expectMarker(first);
      await page.getByRole("button",{name:first.name+" CCTV",exact:true}).click();
      await expectPoint(first);
      await fullPicture();
      for(const item of points){
        await pointsList.getByText(item.name,{exact:true}).click();
        await expectPoint(item);
        await expectMarker(item);
        if(item.slug==="seo-osan-jc")await snap("west");
      }
      assert.deepEqual([...new Set(lookups)].sort(),points.filter(p=>p.itsName).map(p=>p.slug).sort());
      await pointsList.getByText(north.name,{exact:true}).click();
      await expectPoint(north);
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
    }finally{releaseFirst.resolve();await page.close()}
  }
}finally{await browser.close()}
