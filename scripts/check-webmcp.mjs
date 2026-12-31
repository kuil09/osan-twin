// node scripts/check-webmcp.mjs http://localhost:3000
// An isolated browser launch. No flags on the user's regular profile change.
import assert from "node:assert/strict";
import {chromium} from "playwright-core";

const base=new URL(process.argv[2] ?? "http://localhost:3000");
assert.ok(["localhost","127.0.0.1","[::1]"].includes(base.hostname)||base.origin==="https://osan-twin.vercel.app");
const browser=await chromium.launch({channel:"chrome",args:["--enable-features=WebMCPTesting","--enable-blink-features=WebMCP,WebMCPTesting"]});
try {
  for(const route of ["llms.txt","webmcp.md"]) {
    const res=await fetch(new URL(route,base));
    assert.ok(res.ok);
    assert.match(res.headers.get("content-type"),/^text\/(plain|markdown)/);
    assert.ok((await res.text()).startsWith("# 오산 트윈"));
  }
  for (const mode of ["chrome","draft","unsupported"]) {
    const page=await browser.newPage({serviceWorkers:"block",timezoneId:"America/Los_Angeles"});
    const errors=[],reads=[];
    page.on("pageerror",err=>errors.push(err.message));
    await page.route("**/*",r=>{
      const url=new URL(r.request().url());
      if(url.origin!==base.origin) return r.abort();
      if(url.pathname.startsWith("/api/")) reads.push(url.pathname+url.search);
      return r.continue();
    });
    await page.addInitScript(mode=>{
      localStorage.setItem("osan-home",JSON.stringify({name:"private-test-home",lat:37.138489,lon:127.085036}));
      window.draftTools=[];
      if(mode==="draft")Object.defineProperty(window,"toolManager",{value:{
        registerTool:async t=>{window.draftTools.push(t);},
      }});
      if(mode==="unsupported")Object.defineProperty(document,"modelContext",{value:undefined});
    },mode);
    await page.goto(new URL("sources",base).href,{waitUntil:"domcontentloaded"});
    await page.waitForLoadState("networkidle");
    if (mode==="unsupported") assert.equal(await page.locator("header.topbar").count(),1);
    if (mode==="draft") await page.waitForFunction(()=>window.draftTools.length>=6);
    assert.deepEqual(reads,[]);
    if(mode==="chrome") {
      const values=await page.evaluate(async()=>{
        const mc=document.modelContext;
        // Native tool handles must be obtained and consumed in the same document.
        let all=await mc.getTools();
        const end=performance.now()+5000;
        while(all.length<6 && performance.now()<end){
          await new Promise(done=>requestAnimationFrame(done));
          all=await mc.getTools();
        }
        if (all.length!==6) throw Error("Unexpected tool count: "+all.length);
        const run=async (key,input={})=>{
          const result=await mc.executeTool(all.find(t=>t.name==="osan_"+key),input);
          return typeof result==="string"?JSON.parse(result):result;
        };
        return {
          names:all.map(t=>t.name),
          safe:all.every(t=>t.annotations.readOnlyHint&&t.annotations.untrustedContentHint&&t.outputSchema),
          results:await Promise.all([run("find_stops",{query:"대우푸르지오"}), run("bus_schedule",{stationId:"223000268",route:"7"}),
            run("station_departures",{line:"train",direction:"down",day:"tomorrow"}),run("public_places",{query:"보건소"}),
            run("calendar",{view:"periods"}),run("traffic")]),
        };
      });
      assert.equal(new Set(values.names).size,6);
      assert.ok(values.safe);
      assert.doesNotMatch(JSON.stringify(values),/private-test-home/);
      const [stops,bus,rail,health,calendar,roads]=values.results;
      assert.deepEqual(stops.items.map(i=>i.number).sort(),["24379","24380"]);
      assert.equal(bus.items[0].nextStop,"오산마을.한국마트");
      assert.ok(rail.items[0].service&&rail.items[0].date);
      assert.equal(health.items[0].name,"오산시보건소");
      assert.ok(["ok","empty"].includes(calendar.status));
      assert.ok(["ok","unavailable"].includes(roads.status));
      assert.equal(reads.filter(url=>url==="/api/bus-stops").length,1);
      assert.equal(reads.some(url=>/nearby|대우|%EA|lat=|lon=/.test(url)),false);
      assert.ok(reads.filter(url=>url.startsWith("/api/arrivals")).every(url=>url.includes("only=timetable")));
      console.log(browser.version(),values.names.join(", "),reads.length);
    }
    if(mode==="draft") {
      const summary=await page.evaluate(async()=>{
        const tools=window.draftTools;
        const answer=await tools.find(t=>t.name==="osan_public_places").execute({query:"고인돌"});
        return {chrome:(await document.modelContext.getTools()).length,
          safe:tools.every(t=>!t.signal.aborted&&t.naturalLanguageProperties.annotations.effectHint==="none"&&t.naturalLanguageProperties.outputSchema),
          names:tools.map(t=>t.name),park:answer.items[0].name};
      });
      assert.ok(summary.safe);
      assert.equal(summary.chrome,0);
      assert.equal(summary.names.length,6);
      assert.equal(summary.park,"고인돌공원");
    }
    assert.deepEqual(errors,[]);
    console.log(mode,"passed");
    await page.close();
  }
} finally {await browser.close();}
