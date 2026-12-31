// node scripts/check-bus-route-ui.mjs http://localhost:3402 [/tmp]
// Live APIs are intercepted. Only the same-origin app, static files and
// public base map are loaded. No live vehicles or external services.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {chromium} from "playwright-core";

const base=new URL(process.argv[2] || "http://localhost:3000");
assert.ok(["localhost","127.0.0.1","[::1]"].includes(base.hostname) || base.origin==="https://osan-twin.vercel.app");
const fixture=id=>JSON.parse(readFileSync(new URL("../data/bus_shapes/"+id+".json",import.meta.url)));
const village=fixture("GGB241318001"), express=fixture("GGB234001745"), slow=fixture("GGB223000099");
const routes=[village,express,slow];
const browser=await chromium.launch({channel:"chrome"});
try{
  for(const width of [390,1280]){
    const touch=width===390;
    const p=await browser.newPage({viewport:{width,height:touch?844:800},hasTouch:touch,isMobile:touch,
      serviceWorkers:"block",timezoneId:"Asia/Seoul",reducedMotion:"reduce"});
    p.setDefaultTimeout(15000);
    const errors=[], requests=[];
    p.on("pageerror",e=>errors.push(e.message));
    // The route cord is a 10-sided capped cylinder (120 indices) drawn in
    // one instanced batch. Check submitted geometry, not just the select box.
    await p.addInitScript(()=>{
      const gl=WebGL2RenderingContext.prototype;
      const instanced=gl.drawElementsInstanced, arrays=gl.drawArrays;
      let count=0;
      gl.drawElementsInstanced=function(...args){
        if(this.canvas.classList?.contains("map-canvas") && args[1]===120) count+=args[4];
        return instanced.apply(this,args);
      };
      gl.drawArrays=function(...args){
        if(this.canvas.classList?.contains("map-canvas") && args[2]===3){
          window.routeSegments=count;
          count=0;
        }
        return arrays.apply(this,args);
      };
    });
    let fail=true, release;
    await p.route("**/*",async r=>{
      const url=new URL(r.request().url()), path=url.pathname;
      if(url.origin!==base.origin) return r.abort();
      if(r.request().method()==="GET" && (!path.startsWith("/api/") || path.startsWith("/api/data/"))) return r.continue();
      if(path==="/api/buses") return r.fulfill({json:{mode:"live",collected_at:new Date().toISOString(),
        routes:routes.map(({id,route_no,is_village})=>({id,route_no,is_village,running:0})),buses:[]}});
      if(path==="/api/bus-route"){
        const id=url.searchParams.get("id");
        requests.push(id);
        if(id===express.id && fail) return r.fulfill({status:503,json:{}});
        if(id===slow.id) await new Promise(resolve=>{release=resolve;});
        return r.fulfill({json:routes.find(row=>row.id===id)});
      }
      return r.fulfill({status:503,json:{}});
    });
    await p.goto(new URL("/map",base).href,{waitUntil:"domcontentloaded"});
    const click=el=>touch?el.tap():el.click();
    const shot=async name=>{if(process.argv[3]) await p.screenshot({path:join(process.argv[3],"bus-route-"+base.port+"-"+width+"-"+name+".png")});};
    const select=p.locator(".map-route-select"), detail=p.locator(".map-detail");
    const toggle=p.locator(".map-layer-toggle"), bus=p.getByRole("checkbox",{name:"버스",exact:true});
    const panel=p.locator(".map-village"), chip=panel.locator(".village-chips button").first();
    const reset=p.locator(".map-reset");
    const line=async shown=>{
      await p.waitForFunction(yes=>typeof window.routeSegments==="number" && (window.routeSegments>0)===yes,shown);
      return p.evaluate(()=>window.routeSegments);
    };
    const chosen=async route=>{
      await p.locator(".map-detail,.map-village").filter({hasText:route.end}).first().waitFor();
      assert.equal(await select.inputValue(),route.id);
      return line(true);
    };
    const cleared=async()=>{
      await detail.waitFor({state:"detached"});
      assert.equal(await select.inputValue(),"");
      await line(false);
    };
    const delayed=async()=>{
      release=undefined;
      const requested=p.waitForRequest(req=>req.url().includes("bus-route?id="+slow.id));
      await select.selectOption(slow.id);
      await requested;
      await detail.filter({hasText:"불러오는 중"}).waitFor();
      assert.doesNotMatch(await detail.innerText(),/첫차|배차|기점|회차/);
      await line(false);
      assert.equal(typeof release,"function");
    };
    const respond=async()=>{
      const response=p.waitForResponse(r=>r.url().includes("bus-route?id="+slow.id));
      release();
      await response;
      await p.waitForTimeout(250);
    };
    await p.waitForFunction(()=>window.routeSegments===0);
    await select.selectOption(village.id);
    const villageCount=await chosen(village);
    if(touch)await click(toggle);
    await click(bus);
    if(touch)await click(toggle);
    await cleared();
    await shot("off");
    await select.selectOption(village.id);
    assert.equal(await chosen(village),villageCount);
    await select.selectOption(express.id);
    await detail.filter({hasText:"불러오지 못했습니다"}).waitFor();
    assert.doesNotMatch(await detail.innerText(),/아이원|배차|06:00|22:30/);
    await line(false);
    await shot("failed");
    fail=false;
    await click(detail.getByRole("button",{name:"다시 시도"}));
    const expressCount=await chosen(express);
    assert.match(await detail.innerText(),/06:20/);
    await delayed();
    await select.selectOption(village.id);
    await chosen(village);
    await respond();
    assert.equal(await chosen(village),villageCount);
    await delayed();
    if(touch)await click(toggle);
    await click(bus);
    if(touch)await click(toggle);
    await respond();
    await cleared();
    await delayed();
    await click(reset);
    await respond();
    await cleared();
    await click(p.locator(touch?".map-village-toggle":".map-tools-village"));
    await click(chip);
    assert.equal(await chosen(village),villageCount);
    assert.equal(await chip.getAttribute("aria-pressed"),"true");
    await shot("village");
    await click(chip);
    await cleared();
    assert.doesNotMatch(await panel.innerText(),/배차|회차/);
    await click(panel.getByRole("button",{name:"마을버스만"}));
    await click(chip);
    await chosen(village);
    await click(reset);
    await cleared();
    await panel.waitFor({state:"detached"});
    assert.equal(requests.filter(id=>id===village.id).length,1);
    assert.deepEqual(errors,[]);
    console.log(width,{villageCount,expressCount,requests:requests.length},"off, 503, retry, switch, late response, reset, village OK");
    await p.close();
  }
}finally{await browser.close()}
