// node scripts/check-center-navigation.mjs http://localhost:3000
// Use synthetic home locations and the public calendar. Never transmit them.
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
const base=new URL(process.argv[2]??"http://localhost:3000").origin;
const out=process.env.SHOT_DIR;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try{
  const ctx=await browser.newContext();
  const response=await ctx.request.get(base+"/api/calendar");
  assert.ok(response.ok());
  const calendar=await response.json();
  const centers=calendar.local_events.filter(r=>r.community_term);
  assert.equal(centers.length,7);
  await ctx.close();
  // A populated stop card is taller than the network-failure fallback.
  const crowded=centers.find(row=>row.dong==="대원2동");
  assert.ok(crowded);
  for(const [i,row] of [...centers,crowded].entries()){
    const withStops=i===centers.length;
    const width=withStops?320:[390,1280,320][i%3];
    const page=await browser.newPage({viewport:{width,height:width===320?568:850},hasTouch:width<800,isMobile:width<800,
      timezoneId:"Asia/Seoul",serviceWorkers:"block",reducedMotion:"reduce"});
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    const shot=async suffix=>{if(out)await page.screenshot({path:out+"/"+row.id+(withStops?"-stops":"")+suffix+".png",animations:"disabled"})};
    const name=row.dong+" 행정복지센터";
    page.setDefaultTimeout(11000);
    try{
      await page.clock.setFixedTime(new Date("2026-12-31T10:10:10+09:00"));
      await page.addInitScript(home=>localStorage.setItem("osan-home",JSON.stringify(home)),{
        name:"우리집",address:"경기도 오산시",lat:row.lat+.0015,lon:row.lon,dong:row.dong,
      });
      await page.route("**/*",r=>{
        const url=new URL(r.request().url());
        if(url.origin!==base)return r.abort();
        if(withStops && url.pathname==="/api/bus-stops")return r.continue();
        if(url.pathname==="/api/nearby")return r.fulfill({json:{...calendar,places:[],open_places:[],life_places:[],events:[],life:null}});
        if(url.pathname.startsWith("/api/")&&!url.pathname.startsWith("/api/data/"))return r.fulfill({status:503,json:{}});
        return r.continue();
      });
      await page.goto(base,{waitUntil:"domcontentloaded"});
      if(withStops)await page.locator(".brief-platforms").waitFor();
      const label=page.locator(".news-count").filter({hasText:name});
      await label.waitFor();
      assert.equal(await label.count(),1);
      if(width===320) {
        await page.locator(".daily-brief").waitFor();
        const checks=await label.evaluate(async el=>{
          await document.fonts.ready;
          await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
          const rect=el.getBoundingClientRect();
          const controls=[...document.querySelectorAll(".topbar,.home-chip,.daily-brief,.home-dock,.traffic-controls,.home-clay-marker.home")];
          const blocked=controls.filter(node=>{
            const b=node.getBoundingClientRect();
            return rect.left<b.right && rect.right>b.left && rect.top<b.bottom && rect.bottom>b.top;
          }).map(node=>node.className);
          const b=el.querySelector(".news-badge").getBoundingClientRect();
          const front=document.elementFromPoint(b.x+b.width/2,b.y+b.height/2);
          return {visible:el.isConnected && el.contains(front),blocked};
        });
        assert.deepEqual(checks,{visible:true,blocked:[]});
        await shot("-badge");
      }
      await label.locator(".news-badge").click();
      const sheet=page.locator(".detail-sheet");
      const office=sheet.locator(".civic-place");
      await office.waitFor();
      assert.match(await office.innerText(),/(로|길)\s?\d+/);
      assert.equal(await office.getByRole("link",{name:/길찾기/}).count(),1);
      const heading=sheet.locator(".venue-article").filter({hasText:row.dong+" 문화강좌"});
      assert.equal(await heading.count(),1);
      assert.equal(await sheet.locator('a[href*="bIdx=278828"]').count(),0);
      await shot("-map");
      await heading.click();
      await sheet.locator(".center-timetable").waitFor();
      await shot("-table");
      await page.goBack();
      await office.waitFor();
      assert.deepEqual(errors,[]);
      console.log(width,name,withStops?"정류장 포함":"", "공지 배지, 길찾기, 시간표, 뒤로가기 OK");
    } catch(error) {
      console.log(name,(await page.locator(".detail-sheet").innerText({timeout:400}).catch(()=>"")).slice(0,390));
      await shot("-failure");throw error;
    } finally {await page.close()}
  }
}finally{await browser.close()}
