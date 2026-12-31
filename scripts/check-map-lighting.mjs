// node scripts/check-map-lighting.mjs 3000 /tmp [--measure]
// Same public address and camera. No live feeds or requests to external providers.
import {chromium} from "playwright-core";
import assert from "node:assert/strict";
import {join} from "node:path";

const port=Number(process.argv[2]??3000), out=process.argv[3];
assert.ok(Number.isInteger(port) && port>0 && port<65536);
const samples = [["clear","맑음",13],["cloud","흐림",13],["rain","이슬비",13],["night","맑음",22]];
const browser=await chromium.launch({channel:"chrome"});
try {
  for (const width of [1300,390]) {
    const metrics={};
    for(const [key,label,hour] of samples){
      const now=new Date("2026-12-31T"+hour+":38:00+09:00");
      const page=await browser.newPage({viewport:{width,height:width===390?844:780},deviceScaleFactor:width===390?2:1,
        timezoneId:"Asia/Seoul",reducedMotion:"reduce"});
      await page.clock.setFixedTime(now);
      const errors=[];
      page.on("pageerror",e=>errors.push(e.message));
      page.on("console",e=>{if(e.type()==="error" && /shader|webgl/i.test(e.text())) errors.push(e.text());});
      await page.route("**/api/**",r=>{
        const path=new URL(r.request().url()).pathname;
        if(path.startsWith("/api/data/")) return r.continue();
        if(path==="/api/live") return r.fulfill({json:{weather:{source:"kma",label,temp_c:2,observed_at:now.toISOString(),hourly:[],days:[]}}});
        return r.fulfill({status:503,body:"{}"});
      });
      await page.addInitScript(()=>localStorage.setItem("osan-home",JSON.stringify({name:"우리집",lat:37.14796,lon:127.0697,dong:"중앙동",address:"오산시"})));
      await page.goto("http://localhost:"+port+"/",{waitUntil:"domcontentloaded"});
      await page.waitForSelector(".weather-"+(key==="night"?"clear":key)+" .home-clay-marker.home",{timeout:15000});
      await page.addStyleTag({content:".map-labels,.home-page > :not(:has(.map-canvas),.map-wrap){visibility:hidden!important}"});
      const canvas=page.locator("canvas.map-canvas");
      const area=await canvas.boundingBox();
      await page.mouse.move(width*.44,area.y+area.height*.49);
      for(let i=0;i<20;i++) await page.mouse.wheel(0,-143);
      await page.waitForTimeout(450);
      const path=s=>out?join(out,"light-"+port+"-"+width+"-"+key+s+".png"):undefined;
      const png=await canvas.screenshot({path:path("")});
      metrics[key]=await page.evaluate(async b64=>{
        const image=new Image();
        image.src="data:image/png;base64,"+b64;
        await image.decode();
        const el=document.createElement("canvas");
        el.width=image.width;
        el.height=image.height;
        const ctx=el.getContext("2d");
        ctx.drawImage(image,0,0);
        const {data}=ctx.getImageData(0,0,el.width,el.height);
        let sum=0, sq=0, chroma=0, dark=0, n=0;
        for(let i=0;i<data.length;i+=4){
          const r=data[i],g=data[i+1],b=data[i+2];
          const y=.2126*r+.7152*g+.0722*b;
          sum+=y; sq+=y*y; chroma+=Math.max(r,g,b)-Math.min(r,g,b);
          if(y<64) dark++;
          n++;
        }
        const round=v=>Math.round(v*10)/10;
        return {mean:round(sum/n),contrast:round(Math.sqrt(sq/n-(sum/n)**2)),chroma:round(chroma/n),darkPct:round(100*dark/n)};
      },png.toString("base64"));
      console.log(port,width,key,metrics[key]);
      if(out && key==="rain"){
        await page.mouse.down({button:"right"});
        await page.mouse.move(width*.70,area.y+area.height*.62,{steps:8});
        await page.mouse.up({button:"right"});
        await page.waitForTimeout(400);
        await canvas.screenshot({path:path("-rot")});
      }
      assert.deepEqual(errors,[]);
      await page.close();
    }
    if(!process.argv.includes("--measure")){
      const {clear,cloud,rain,night}=metrics;
      assert.ok(clear.mean>cloud.mean && cloud.mean>rain.mean && rain.mean>night.mean);
      assert.ok(rain.mean>=clear.mean*.90 && night.mean>=clear.mean*.72);
      assert.ok(rain.chroma>=clear.chroma*.70);
    }
  }
}finally{await browser.close()}
