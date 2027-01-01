// node scripts/check-camera-dialog.mjs http://localhost:3000
// Offline H.264/MP4 and HLS fixtures in Chrome. No upstream media or keys.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright-core";
import sites from "../src/lib/map/traffic-cameras.json" with {type:"json"};

const target=process.argv[2]||"3000";
const base=new URL(/^\d+$/.test(target) ? "http://localhost:"+target : target).origin;
const out=process.env.SHOT_DIR;
if (out) await mkdir(out,{recursive:true});
const dir=await mkdtemp(join(tmpdir(),"osan-cctv-"));
const file=join(dir,"test.mp4");
let browser;
try {
  execFileSync("ffmpeg",["-nostdin","-loglevel","error","-f","lavfi","-i","testsrc2=size=320x180:rate=15:duration=12",
    "-an","-g","30","-pix_fmt","yuv420p","-c:v","libx264","-preset","ultrafast","-movflags","+faststart",file]);
  execFileSync("ffmpeg",["-nostdin","-loglevel","error","-i",file,"-c","copy","-f","hls","-hls_time","2",
    "-hls_list_size","0","-hls_segment_filename",join(dir,"part%d.ts"),join(dir,"index.m3u8")]);
  browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
  for(const width of [320,390,1280]) {
    const touch=width<820;
    const page=await browser.newPage({viewport:{width,height:width===320?640:844},isMobile:touch,
      hasTouch:touch,reducedMotion:"reduce",serviceWorkers:"block",timezoneId:"Asia/Seoul"});
    const click=node=>touch?node.tap():node.click();
    const errors=[],requests=[],files=[],external=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(16000);
    const a=sites.items.find(s=>s.slug==="osan-ic");
    const b=sites.items.find(s=>s.slug==="osan");
    const viewers=[a,b].map((s,i)=>({name:i?"[경부선] 오산":s.name,id:(i?"a":"b").repeat(24),lat:s.lat,lon:s.lon,provider:"국가교통정보센터"}));
    await page.addInitScript(({lat,lon})=>{
      localStorage.setItem("osan-home",JSON.stringify({lat,lon,name:"오산IC",address:"경기대로",dong:"대원1동"}));
    },{lat:a.lat,lon:a.lon});
    let nearby=false, directories=0, cold=false;
    const release=Promise.withResolvers();
    const directPoints=[];
    const embeds=[];
    await page.route("**/*",async route=>{
      const u=new URL(route.request().url());
      if(u.hostname==="mylink.kr") {
        embeds.push(u.pathname);
        return route.fulfill({contentType:"text/html",body:"<p>Selected point</p>"});
      }
      if(u.hostname==="its.go.kr") {
        const name=u.pathname.slice(1);
        if(!/^(test\.mp4|index\.m3u8|part\d+\.ts)$/.test(name)) return route.abort();
        files.push(name);
        const type=name.endsWith("ts")?"video/mp2t":name.endsWith("mp4")?"video/mp4":"application/vnd.apple.mpegurl";
        return route.fulfill({path:join(dir,name),contentType:type,headers:{"Access-Control-Allow-Origin":"*","Cache-Control":"no-store"}});
      }
      if(u.origin!==base) {
        if(u.protocol==="https:" && u.hostname!=="cdn.jsdelivr.net") external.push(u.hostname);
        return route.abort();
      }
      if(u.pathname==="/api/cameras") {
        const point=u.searchParams.get("point");
        if (point) {
          directPoints.push(point);
          if (point==="stadium") return route.fulfill({json:{available:true,url:"https://its.go.kr/index.m3u8"}});
          return route.fulfill({json:{available:false,url:null}});
        }
        const id=u.searchParams.get("id");
        requests.push(id);
        if (!id) {
          directories++;
          if (cold) await release.promise;
          // Deliberately slow: no dependency on the directory for a mapped point.
          await new Promise(resolve=>setTimeout(resolve,nearby?500:200));
          return route.fulfill({json:{items:nearby?[viewers[1]]:viewers,available:true}});
        }
        const name=id===viewers[0].id?"index.m3u8":"test.mp4";
        return route.fulfill({json:{available:true,url:"https://its.go.kr/"+name}});
      }
      if(u.pathname.startsWith("/api/")&&!u.pathname.startsWith("/api/data/"))return route.fulfill({status:503,json:{}});
      return route.continue();
    });
    const sheet=page.locator(".detail-sheet");
    const video=page.locator(".camera-player video");
    async function playing(name) {
      const stream=video.filter({visible:true});
      await stream.waitFor();
      assert.equal(await stream.getAttribute("aria-label"),name+" 교통 영상");
      await page.waitForFunction(()=>{
        const v=document.querySelector(".camera-player video");
        return v?.videoWidth===320 && v.videoHeight===180 && !v.paused && v.muted && v.playsInline && v.currentTime>.3;
      });
      const first=await stream.evaluate(v=>v.currentTime);
      await page.waitForFunction(s=>document.querySelector(".camera-player video")?.currentTime>s+.22,first);
      const rect=await stream.boundingBox();
      assert.ok(rect.y>=0 && rect.y+rect.height<=page.viewportSize().height+1,JSON.stringify(rect));
      assert.equal(await page.locator("video").count(),1);
      assert.equal(await page.locator("iframe,.camera-open,dialog.camera-dialog").count(),0);
    }
    const released=async previous=>{
      await page.waitForFunction(v=>!v.isConnected && v.paused && !v.hasAttribute("src") && !v.srcObject,previous);
      await previous.dispose();
    };
    const snap=async s=>{ if(out)await page.screenshot({path:join(out,width+"-"+s+".png"),animations:"disabled"}); };
    try {
      await page.goto(base,{waitUntil:"domcontentloaded"});
      const menu=page.locator(".traffic-controls").getByRole("button",{name:"도로 상황·CCTV",exact:true});
      await menu.waitFor();
      assert.deepEqual(requests,[]);
      const directory=page.waitForResponse(r=>r.url()===base+"/api/cameras");
      await click(menu);
      await page.locator(".traffic-overview").waitFor();
      assert.deepEqual(requests,[]);
      assert.equal(await page.locator(".camera-player").count(),0);
      await click(page.locator(".road-junctions button").first());
      await page.frameLocator(".camera-viewport iframe").getByText("Selected point").waitFor();
      assert.deepEqual(embeds,["/cctv/17358"]);
      assert.equal(page.url(),base+"/#cctv/osan-ic");
      await directory;
      await page.waitForTimeout(240);
      assert.equal(await video.count(),0);
      assert.deepEqual(requests,[null]);
      await click(page.locator(".camera-list").getByText(b.name,{exact:true}));
      await playing(viewers[1].name);
      await click(page.locator(".camera-list").getByText(a.name,{exact:true}));
      await playing(viewers[0].name);
      assert.deepEqual(requests,[null,viewers[1].id,viewers[0].id]);
      assert.ok(files.includes("index.m3u8") && files.some(s=>s.endsWith(".ts")));
      await snap("hls");
      let previous=await video.elementHandle();
      await click(page.locator(".camera-list").getByText(b.name,{exact:true}));
      await released(previous);
      await playing(viewers[1].name);
      assert.ok(page.url().endsWith("/#cctv/osan"));
      assert.equal(requests.at(-1),viewers[1].id);
      await snap("mp4");
      previous=await video.elementHandle();
      await page.evaluate(()=>{
        Object.defineProperty(document,"hidden",{value:true,configurable:true});
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await released(previous);
      const n=requests.length;
      await page.evaluate(()=>{
        delete document.hidden;
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await page.locator(".camera-resume").waitFor();
      assert.equal(await video.count(),0);
      assert.equal(requests.length,n);
      await click(page.getByRole("button",{name:"다시 연결",exact:true}));
      await playing(viewers[1].name);
      previous=await video.elementHandle();
      await page.goBack();
      await released(previous);
      await page.locator(".traffic-overview").waitFor();
      assert.equal(page.url(),base+"/#traffic");
      await page.goBack();
      await sheet.waitFor({state:"hidden"});
      nearby=true;
      await page.goto(base+"/#cctv/osan-ic",{waitUntil:"domcontentloaded"});
      await page.frameLocator(".camera-viewport iframe").getByText("Selected point").waitFor();
      await page.waitForTimeout(800);
      assert.equal(embeds.at(-1),"/cctv/17358");
      assert.equal(await page.locator(".camera-near,.camera-guide,video").count(),0);
      assert.equal(directories,3);
      await snap("exact");
      await click(sheet.locator(".sheet-close"));
      await page.locator(".camera-viewport").waitFor({state:"detached"});
      // A bookmark must request its own stream before the list responds.
      cold=true;
      const frameCount=embeds.length;
      await page.goto(base+"/#cctv/stadium",{waitUntil:"domcontentloaded"});
      await playing(sites.items.find(p=>p.slug==="stadium").itsName);
      assert.deepEqual(directPoints,["stadium"]);
      assert.equal(embeds.length,frameCount);
      previous=await video.elementHandle();
      release.resolve();
      await page.waitForTimeout(700);
      assert.equal(await previous.evaluate(v=>v.isConnected&&!v.paused),true);
      await click(page.locator(".camera-list").getByText("세교지하차도3",{exact:true}));
      await released(previous);
      await page.frameLocator(".camera-viewport iframe").getByText("Selected point").waitFor();
      assert.equal(embeds.at(-1),"/cctv/3532");
      assert.equal(page.url(),base+"/#cctv/segyo-underpass-3");
      assert.equal(await video.count(),0);
      await click(sheet.locator(".sheet-close"));
      await page.locator(".camera-viewport").waitFor({state:"detached"});
      assert.deepEqual(external,[]);
      assert.deepEqual(errors,[]);
      console.log(width,"모의 HLS·MP4 자동 재생, 지점 전환, 탭 숨김, 뒤로, 이웃 영상 차단, 닫기 OK");
    } catch(e) {
      await snap("failed");
      console.log(width,await page.locator(".camera-panel").innerText({timeout:1000}).catch(()=>"no panel"),requests.length,files.slice(-4),errors);
      throw e;
    } finally {release.resolve();await page.close();}
  }
} finally {
  await browser?.close();
  await rm(dir,{recursive:true,force:true});
}
