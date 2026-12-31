// node scripts/bench-map-ready.mjs 3364 2
// Compare two previews with alternating order, startup only:
// node scripts/bench-map-ready.mjs 3364 2 3366
// Local Chrome only. The following cold/warm pair shares the browser cache,
// not the JS heap. No route mocking, production traffic or personal addresses.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const ports=[Number(process.argv[2] ?? 3000)];
if(process.argv[4]) ports.push(Number(process.argv[4]));
const runs=Number(process.argv[3] ?? 1);
for(const port of ports) assert(Number.isInteger(port) && port>0 && port<65536);
assert(Number.isInteger(runs) && runs>0);
const browser=await chromium.launch({channel:"chrome"});
try {
  for(let run=1;run<=runs;run++) for(const width of [390,1280]) for(const path of ["/","/map"])
  for(const port of run%2 ? ports : ports.toReversed()){
    const page=await browser.newPage({
      viewport:{width,height:width===390?844:800},deviceScaleFactor:width===390?2:1,timezoneId:"Asia/Seoul",
    });
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    await page.addInitScript(()=>{
      localStorage.setItem("osan-home",JSON.stringify({lat:37.15168,lon:127.07106,name:"오색시장 인근",dong:"중앙동"}));
      const m=window.mapMetrics={frames:[],tasks:[],canvas:0,paint:0,buttons:0,buffers:0,uploads:0,bytes:0,replaced:0};
      const round=Math.round;
      new PerformanceObserver(l=>{for(const e of l.getEntries())m.tasks.push([round(e.startTime),round(e.duration)])})
        .observe({type:"longtask",buffered:true});
      const wrap=(obj,name,call)=>{
        const orig=obj[name];
        obj[name]=function(...args){call(this,args);return orig.apply(this,args)};
      };
      wrap(Document.prototype,"createElement",(_,a)=>{if(a[0]==="button")m.buttons++});
      wrap(Element.prototype,"replaceChildren",el=>{if(el.parentElement?.classList.contains("map-labels"))m.replaced++});
      const gl=WebGL2RenderingContext.prototype;
      let frame=null;
      wrap(gl,"createBuffer",()=>m.buffers++);
      wrap(gl,"bufferSubData",(_,args)=>{m.uploads++;m.bytes+=(args[4]!=null?args[4]*args[2].BYTES_PER_ELEMENT:args[2].byteLength)||0});
      for(const key of ["drawArrays","drawElements","drawArraysInstanced","drawElementsInstanced"])wrap(gl,key,(context,args)=>{
        if(!context.canvas.classList?.contains("map-canvas"))return;
        const count=args[key.startsWith("drawArrays")?2:1];
        if(!frame){
          const batch=frame={ms:round(performance.now()),draws:0,vertices:0};
          requestAnimationFrame(()=>{
            frame=null;
            if(batch.vertices<100000)return;
            m.frames.push(batch);
            // A full scene was submitted before this tick. rAF is a browser
            // presentation opportunity, not a GPU-completion timestamp.
            if(!m.paint && !document.querySelector(".map-status") && document.querySelector(".map-labels button")){
              m.paint=round(performance.now());
            }
          });
        }
        frame.draws++;
        frame.vertices+=count*(key.endsWith("Instanced")?args.at(-1):1);
      });
      const mounted=()=>{if(document.querySelector(".map-wrap canvas.map-canvas"))m.canvas=round(performance.now());else requestAnimationFrame(mounted)};
      requestAnimationFrame(mounted);
    });
    for (const cache of ["cold","warm"]){
      await page.goto("http://localhost:"+port+path,{waitUntil:"domcontentloaded"});
      await page.waitForFunction(()=>window.mapMetrics.paint>0,undefined,{timeout:15000});
      await page.waitForTimeout(750);
      const startup=await page.evaluate(()=>{
        const m=window.mapMetrics;
        const resources=performance.getEntriesByType("resource");
        const files=resources.filter(f=>f.name.includes("/api/data/"));
        const largest=m.tasks.toSorted((a,b)=>b[1]-a[1])[0]??[];
        return {
          canvas:m.canvas,files:files.length,transfer:files.reduce((a,b)=>a+b.transferSize,0),
          firstFile:Math.round(Math.min(...files.map(f=>f.startTime))),
          lastFile:Math.round(Math.max(...files.map(f=>f.responseEnd))),
          firstSubmit:m.frames[0]?.ms,firstPaint:m.paint,largestTask:largest,
          frames:m.frames.length,buttons:m.buttons,buffers:m.buffers,uploads:m.uploads,
          jsBytes:resources.filter(f=>f.name.includes(".js")).reduce((a,b)=>a+b.transferSize,0)
        };
      });
      const output={port,run,width,path,cache,startup};
      if(cache==="warm" && ports.length===1){
        const sample=async()=>page.evaluate(()=>{
          const m=window.mapMetrics;
          return {frames:m.frames.length,draws:m.frames.reduce((s,f)=>s+f.draws,0),buttons:m.buttons,buffers:m.buffers,updates:m.uploads,bytes:m.bytes,replaced:m.replaced};
        });
        const diff=(a,b)=>Object.fromEntries(Object.keys(a).map(k=>[k,b[k]-a[k]]));
        let prev=await sample();
        await page.waitForTimeout(1000);
        let next=await sample();
        output.idle=diff(prev,next);
        prev=next;
        const target=path==="/"?page.getByRole("button",{name:"행사·공지",exact:true}):
          page.locator(width===390?".map-layer-toggle":".map-tools button").first();
        for(let n=0;n<4;n++){
          await target.click({timeout:5000});
          await page.waitForTimeout(550);
        }
        next=await sample();
        output.fourToggles=diff(prev,next);
      }
      console.log(JSON.stringify(output));
      assert.deepEqual(errors,[]);
    }
    await page.close();
  }
} finally {await browser.close()}
