// node scripts/bench-map-edges.mjs 3369 /tmp/osansrc
// Local browser. Same public road, viewport and camera; no pixel stretching.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { join } from "node:path";
const port=Number(process.argv[2]??3000), out=process.argv[3];
assert.ok(Number.isInteger(port) && port>0 && port<65536);
const browser=await chromium.launch({channel:"chrome"});
try{
  for(const width of [390,1280]){
    const page=await browser.newPage({viewport:{width,height:width===390?844:800},deviceScaleFactor:width===390?2:1,timezoneId:"Asia/Seoul"});
    const errors=[];
    page.on("pageerror",error=>errors.push(error.message));
    page.on("console",e=>{ if(e.type()==="error" && /shader|webgl/i.test(e.text()))errors.push(e.text()); });
    await page.addInitScript(()=>{
      localStorage.setItem("osan-home",JSON.stringify({lat:37.13439722,lon:127.07219722,name:"지도 점검",address:"경기대로 107",dong:"대원1동"}));
      const m=window.sceneMetrics={samples:[],draws:0,triangles:0,frames:[]};
      const gl=WebGL2RenderingContext.prototype;
      for(const key of ["renderbufferStorageMultisample","drawArrays","drawElements","drawArraysInstanced","drawElementsInstanced"]){
        const fn=gl[key];
        gl[key]=function(...args){
          if(this.canvas.classList?.contains("map-canvas")){
            if(key==="renderbufferStorageMultisample")m.samples.push(args[1]);
            else {
              m.draws++;
              m.triangles+=(args[key.startsWith("drawArrays")?2:1]*(key.endsWith("Instanced")?args.at(-1):1))/3;
              if(key==='drawArrays' && args[2]===3){
                m.frames.push([performance.now(),m.draws,m.triangles]);
                m.draws=0;m.triangles=0;
              }
            }
          }
          return fn.apply(this,args);
        };
      }
    });
    await page.goto("http://localhost:"+port+"/",{waitUntil:"domcontentloaded"});
    await page.waitForSelector(".home-clay-marker.home",{timeout:15000});
    await page.waitForTimeout(1050);
    if(out) await page.screenshot({path:join(out,`map-edge-${port}-${width}.png`)});
    // Browser screenshot of the rendered scene alone. Exclude HTML labels,
    // not any WebGL content; a temporary CSS rule is local to this test page.
    const style=await page.addStyleTag({content:".map-labels, .home-page > :not(:has(.map-canvas),.map-wrap) {visibility:hidden!important}"});
    const canvas=page.locator("canvas.map-canvas");
    const png=await canvas.screenshot();
    const result=await page.evaluate(async b64=>{
      const picture=new Image();
      picture.src="data:image/png;base64,"+b64;
      await picture.decode();
      const w=picture.width,h=picture.height;
      const view=document.createElement("canvas");
      view.width=w;view.height=h;
      const c=view.getContext("2d");c.drawImage(picture,0,0);
      const rgb=c.getImageData(0,0,w,h).data;
      const gray=i=>.2126*rgb[4*i]+.7152*rgb[4*i+1]+.0722*rgb[4*i+2];
      let edges=0,tv=0,lap=0,mean=0,n=0,sq=0;
      // Central in-focus band only. High second differences quantify
      // abrupt one-pixel jumps; TV and contrast detect blanket defocus.
      for(let y=Math.floor(h*.37);y<h*.63;y++)for(let x=1;x<w-1;x++){
        const i=y*w+x,g=gray(i);
        const gx=gray(i+1)-g,gy=gray(i+w)-g;
        if(Math.max(Math.abs(gx),Math.abs(gy))>32)edges++;
        tv+=Math.abs(gx)+Math.abs(gy);
        lap+=Math.abs(gx+gy-2*g+gray(i-1)+gray(i-w));
        n++;mean+=g;sq+=g*g;
      }
      const round=v=>Math.round(v*100)/100;
      const el=document.querySelector("canvas.map-canvas");
      const m=window.sceneMetrics;
      return {buffer:[el.width,el.height],screen:[w,h],samples:Math.max(0,...m.samples),draws:m.frames.at(-1)?.[1],triangles:m.frames.at(-1)?.[2],jumpsPer10k:round(10000*edges/n),tv:round(tv/n),lap:round(lap/n),contrast:round(Math.sqrt(sq/n-(mean/n)**2)),brightness:round(mean/n)};
    },png.toString("base64"));
    await style.evaluate(el=>el.remove());
    await page.evaluate(()=>{window.sceneMetrics.frames.length=0;});
    await page.mouse.move(width/2,495);await page.mouse.down();
    await page.mouse.move(width/2+100,525,{steps:32});
    await page.mouse.up();
    assert.deepEqual(errors,[]);
    const drag=await page.evaluate(()=>{
      // Browser submission timestamps, not physical GPU completion.
      const f=window.sceneMetrics.frames.map(v=>v[0]);
      const gaps=f.slice(1).map((t,i)=>t-f[i]).sort((a,b)=>a-b);
      return {frames:f.length,medianMs:Math.round(gaps[Math.floor(gaps.length*.5)]),p90Ms:Math.round(gaps[Math.floor(gaps.length*.9)])};
    });
    assert.ok(drag.frames>2);
    console.log(JSON.stringify({port,width,...result,drag}));
    await page.close();
  }
}finally{await browser.close()}
