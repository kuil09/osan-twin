// Start a local production build without keys. Use only a public landmark as a test location.
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, webkit } from "playwright-core";

const base=new URL(process.argv[2] || "http://localhost:3000");
assert.ok(["localhost","127.0.0.1"].includes(base.hostname));
const useWebKit=process.argv.includes("--webkit");
const browser=await (useWebKit ? webkit.launch() : chromium.launch({channel:"chrome"}));
const dir=process.env.SHOT_DIR;
const home={name:"공개 위치",lat:37.134397,lon:127.072197,dong:"대원1동",address:"경기대로 107"};
if(dir) await mkdir(dir,{recursive:true});
try {
  for(const [width,height,large] of [[375,740],[320,480],[320,568,true],[375,740,true],[812,375],[568,320],[1280,800]]) {
    const touch=width<820;
    const id=width+"x"+height+(large?"-large":"");
    const page=await browser.newPage({viewport:{width,height},hasTouch:touch,isMobile:touch,
      locale:"ko-KR",timezoneId:"Asia/Seoul",reducedMotion:"reduce"});
    const errors=[];
    let calls=0;
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(11000);
    await page.clock.install({time:new Date("2027-01-05T10:00:00+09:00")});
    await page.route("**/api/arrivals?*",route=>{
      const p=new URL(route.request().url()).searchParams;
      if(!p.has("only")) calls++;
      return route.fulfill({json:{station_id:p.get("stationId"),status:"unavailable",arrivals:[],checked_at:null}});
    });
    await page.route(/\/api\/(live|traffic|buses)(?:\?|$)/,r=>r.fulfill({status:503,json:{}}));
    const freshTraffic=width<=375 || height<=375;
    if(freshTraffic) await page.route("**/api/traffic**",r=>r.fulfill({json:{
      roads:[{road:"경부고속도로",speed:14},{road:"경기대로",speed:36},{road:"동부대로",speed:42}],
      stale:false,unavailable:false,fetchedAt:"2027-01-05T09:58:00+09:00",
    }}));
    const loc=s=>page.locator(s);
    const act=async button=>{
      if(touch) await button.tap();
      else { await button.focus(); await page.keyboard.press("Enter"); }
    };
    const shot=async name=>{
      if(dir) await page.screenshot({path:dir+"/"+id+"-"+name+".png",animations:"disabled"});
      const overflow=await page.evaluate(()=>[...document.querySelectorAll(
        "body,.desktop-nav,.visitor-links,.daily-brief,.detail-sheet,.home-dock,.panel-actions,.service-pair,.health-row"
      )].filter(e=>e.clientWidth && e.scrollWidth>e.clientWidth+2).map(e=>e.className));
      assert.deepEqual(overflow,[],id+" "+name+" horizontal overflow "+overflow);
      assert.deepEqual(errors,[]);
    };
    const targets=async s=>{
      const buttons=loc(s);
      await buttons.first().waitFor();
      const bad=await buttons.evaluateAll(nodes=>nodes.filter(e=>{
        const r=e.getBoundingClientRect();
        return r.height<43.5 || r.width<43.5 || r.x<-.5 || r.right>innerWidth+.5 ||
          r.y<-.5 || r.bottom>innerHeight+.5 || !e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));
      }).map(e=>e.textContent.slice(0,14)));
      assert.deepEqual(bad,[],id+" target "+bad);
    };
    const clearLabels=async()=>{
      // The name and time must remain a single, legible target.
      assert.equal(await page.evaluate(()=>{
        const blocks=Array.from(document.querySelectorAll(".daily-brief,.home-chip,.home-dock,.traffic-controls,.register-bar"),el=>el.getBoundingClientRect());
        return [...document.querySelectorAll(".map-labels .time-label")].filter(el=>{
          const r=el.getBoundingClientRect();
          return blocks.some(b=>r.left<b.right && r.right>b.left && r.top<b.bottom && r.bottom>b.top);
        }).length;
      }),0,id+" clipped opening hours");
    };
    const open=async()=>{
      await page.goto(base.href,{waitUntil:"domcontentloaded"});
      if(large) await page.addStyleTag({content:"html {font-size:125% !important}"});
    };
    try {
      await open();
      await loc(".visitor-links").waitFor();
      assert.equal(await loc(".visitor-links button").count(),5);
      if(freshTraffic) await loc(".traffic-controls .road-legend").waitFor({state:"attached"});
      await loc(".register-sheet .home-save:enabled").waitFor();
      await loc(".register-map .home-target").waitFor();
      await shot("register");
      await clearLabels();
      await targets(".register-actions .home-save,.visitor-links button,.desktop-nav a:visible,.desktop-nav button:visible");
      await page.evaluate(h=>localStorage.setItem("osan-home",JSON.stringify(h)),home);
      await open();
      const dock=loc(".home-dock button");
      await loc(".brief-stops").waitFor();
      await loc(".home-clay-marker.home").waitFor();
      await page.waitForFunction(()=>{
        const marker=document.querySelector(".home-clay-marker.home");
        if(!marker) return false;
        const rect=marker.getBoundingClientRect();
        return marker.contains(document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2));
      });
      if(freshTraffic) await loc(".traffic-controls .road-legend").waitFor();
      await shot("home");
      assert.equal(await dock.count(),5);
      const overlaps=await page.evaluate(()=>{
        const nodes=[".home-chip",".daily-brief",".traffic-controls",".home-dock",".home-clay-marker.home"].map(s=>document.querySelector(s));
        return nodes.flatMap((el,i)=>nodes.slice(i+1).flatMap(other=>{
          if(!el || !other) return [];
          const a=el.getBoundingClientRect(),b=other.getBoundingClientRect();
          return a.left<b.right && b.left<a.right && a.top<b.bottom && b.top<a.bottom ? [el.className+" / "+other.className] : [];
        }));
      });
      assert.deepEqual(overlaps,[],id+" controls "+overlaps);
      await clearLabels();
      assert.equal(await loc(".brief-health").evaluate(e=>[...e.children].every(x=>x.scrollWidth<=x.clientWidth+1)),true);
      await targets(".home-dock button,.desktop-nav a:visible,.desktop-nav button:visible");
      const section=id=>loc('[data-section="'+id+'"]');
      const panel=loc(".detail-sheet");
      const close=async()=>{await act(panel.locator(".sheet-close"));await panel.waitFor({state:"hidden"})};
      const pausePoll=async()=>{
        await page.waitForTimeout(200);
        const last=calls;
        assert.ok(last>0,"morning request");
        await page.clock.fastForward(145000);
        await page.waitForTimeout(150);
        assert.equal(calls,last,"no live arrivals while hidden or planning tomorrow");
      };
      if(width===375 && !large) {
        await act(page.getByRole("button",{name:"내일 준비",exact:true}));
        await loc('.daily-brief[data-night="true"]').waitFor();
        await pausePoll();
        await act(page.getByRole("button",{name:"아침 출발",exact:true}));
      }
      await act(section("today"));
      await panel.locator(".service-tile").first().waitFor();
      await shot("services");
      await targets(".detail-sheet .sheet-close,.home-dock button");
      assert.equal(await loc(".daily-brief:visible").count(),0);
      assert.equal(await panel.locator("h2").count(),1);
      assert.equal(await section("today").getAttribute("aria-expanded"),"true");
      if(width===375 && !large) await pausePoll();
      const clinic=loc('[data-entry="service-clinic"]');
      await act(clinic);
      const row=loc(".health-row").first();
      await row.waitFor();
      const entry=await row.getAttribute("data-entry");
      await act(row);
      await loc(".place-head").waitFor();
      await shot("place");
      await act(panel.locator(".sheet-back"));
      await row.waitFor();
      assert.equal(await page.evaluate(()=>document.activeElement?.dataset.entry),entry);
      await act(panel.locator(".sheet-back"));
      await clinic.waitFor();
      assert.equal(await page.evaluate(()=>document.activeElement?.dataset.entry),"service-clinic");
      await act(section("officials"));
      const refine=loc(".civic-refine");
      await refine.waitFor();
      assert.equal(await refine.getAttribute("aria-expanded"),"false");
      await act(refine);
      assert.equal(await refine.getAttribute("aria-expanded"),"true");
      await shot("council");
      await close();
      await loc(".daily-brief").waitFor();
      assert.deepEqual(errors,[]);
      console.log(id,"ok");
    } catch(error) {
      if(dir) await page.screenshot({path:dir+"/"+id+"-failed.png"});
      throw error;
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
