// node scripts/check-map-visibility.mjs http://localhost:3366 [existing-screenshot-directory]
import assert from "node:assert/strict";
import { join } from "node:path";
import { chromium } from "playwright-core";

const base=process.argv[2] ?? "http://localhost:3000";
const out=process.argv[3];
const browser=await chromium.launch({channel:"chrome"});
try {
  for (const width of [390,1280]) {
    const page=await browser.newPage({viewport:{width,height:width===390?844:800},timezoneId:"Asia/Seoul"});
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(10_000);
    const snap=async name=>{
      if (out) await page.screenshot({path:join(out,`visibility-${width}-${name}.png`)});
    };
    const check=async name=>{
      await page.waitForTimeout(350);
      await snap(name);
      const {count,blocked,overlap}=await page.evaluate(()=>{
        const buttons=[...document.querySelectorAll(".map-labels button:not([hidden])")];
        const controls=[...document.querySelectorAll(".map-wrap > :is(.map-tools,.map-feed,.map-zoom,.map-route-select,.map-village-toggle,.map-layer-toggle,.map-reset)")];
        const crosses=(a,b)=>Math.min(a.right,b.right)-Math.max(a.left,b.left)>0 &&
          Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top)>0;
        const blocked=[],overlap=[];
        for(const [i,el] of buttons.entries()) {
          const r=el.getBoundingClientRect();
          const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
          if(!el.contains(hit) || controls.some(c=>crosses(r,c.getBoundingClientRect()))) blocked.push(el.innerText);
          for(const other of buttons.slice(0,i)) {
            if(crosses(r,other.getBoundingClientRect())) overlap.push([el.innerText,other.innerText]);
          }
        }
        return {count:buttons.length,blocked,overlap};
      });
      console.log(width,name,{count,blocked,overlap});
      assert.ok(count>0);
      assert.deepEqual(blocked,[]);
      assert.deepEqual(overlap,[]);
    };
    await page.goto(base+"/map",{waitUntil:"domcontentloaded"});
    await page.locator(".map-life.community_center").first().waitFor();
    const toggle=page.locator(width===390?".map-layer-toggle":".map-tools button").first();
    for (const open of [true,false,true,false]){
      if(await page.locator(".map-wrap.tools-open").count()!==Number(open)) await toggle.click();
      await check(open?"open":"closed");
      if (!open && width===1280) await page.locator('.map-labels [data-name="세마역"]').waitFor();
    }
    await page.mouse.move(width===390?195:800,370);
    for(let i=0;i<13;i++) await page.mouse.wheel(0,-115);
    await check("zoom");
    // Public fixture on 경기대로, never read a user's saved home.
    await page.addInitScript(()=>localStorage.setItem("osan-home",JSON.stringify({
      lat:37.13439722,lon:127.07219722,name:"지도 점검",address:"경기대로 107",dong:"대원1동",
    })));
    await page.goto(base+"/",{waitUntil:"domcontentloaded"});
    await page.locator(".home-clay-marker.home img").waitFor();
    await page.waitForTimeout(1000);
    await check("home");
    assert.equal(await page.locator(".map-labels img").count(),1);
    const conflict=await page.evaluate(()=>{
      const home=document.querySelector(".home-clay-marker.home").getBoundingClientRect();
      return [...document.querySelectorAll(".map-labels button:not(.home)")].filter(el=>{
        const b=el.getBoundingClientRect();
        return b.right>home.left && b.left<home.right && b.top<home.bottom && b.bottom>home.top-18;
      }).map(el=>el.innerText);
    });
    assert.deepEqual(conflict,[]);
    assert.deepEqual(errors,[]);
    await page.close();
  }
} finally { await browser.close(); }
