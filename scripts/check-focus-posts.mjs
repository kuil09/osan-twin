// node scripts/check-focus-posts.mjs http://localhost:3461
// Public facilities only. Replay one real feed for both layouts. No live
// transport, stored personal locations, or visits to third-party articles.
import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright-core";
const root=new URL(process.argv[2] || "http://localhost:3461");
assert.ok(["localhost","127.0.0.1","[::1]"].includes(root.hostname)||root.origin==="https://osan-twin.vercel.app");
const out=process.env.SHOT_DIR || "/tmp/osansrc/focus-posts";
await mkdir(out,{recursive:true});
const example={id:"yooa0618-224537879326-독산성과 세마대지",name:"독산성과 세마대지",
  lat:37.1828,lon:127.019,title:"2027년 독산성 해맞이 공식 행사 취소 안내",date:"2026-12-31",
  time:"11:44",through:"2027-01-01",source:"조용호 시장 블로그",url:"https://blog.naver.com/yooa0618/224537879326"};
const midnight=process.argv.includes("--midnight");
const fixture=midnight||process.argv.includes("--fixture");
if(midnight)example.title="2027년 새해 첫날 독산성과 세마대지에서 열릴 예정이었던 새해맞이 공식 행사 취소 안내";
const feed=fixture?{posts:[example]}:await (await fetch(new URL("/api/local-posts",root))).json();
const venues=process.argv.includes("--venues");
const targets=venues ? feed.posts : [feed.posts.find(row=>row.name===example.name) ?? feed.posts[0]];
assert.ok(targets[0],"No recent public posts. Use --fixture to replay 2027-01-01.");
console.log("feed",fixture?"fixture":"real",targets.map(p=>p.name));
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const failures=[];
try{
  for(const width of (process.env.WIDTHS||"320,390,1280").split(",").map(Number)) for(const post of targets) {
    const page=await browser.newPage({viewport:{width,height:844},hasTouch:width<=430,timezoneId:"Asia/Seoul",reducedMotion:"reduce",serviceWorkers:"block"});
    page.setDefaultTimeout(12000);
    if(midnight)await page.clock.install({time:new Date("2027-01-01T23:51:00+09:00")});
    else if(fixture)await page.clock.setFixedTime(new Date("2027-01-01T09:00:00+09:00"));
    const errors=[],reads=[];
    page.on("pageerror",err=>errors.push(err.message));
    await page.addInitScript(({lat,lon})=>localStorage.setItem("osan-home",JSON.stringify({
      lat:lat+0.00028,lon:lon-0.00085,name:"테스트 집",address:"경기도 오산시",dong:"세마동",
    })),post);
    await page.route("**/*",route=>{
      const url=new URL(route.request().url());
      if(url.origin!==root.origin)return route.abort();
      const p=url.pathname;
      if(!p.startsWith("/api/")||p.startsWith("/api/data/")||p==="/api/bus-stops")return route.continue();
      if(p==="/api/local-posts"){reads.push(url.search);return route.fulfill({json:feed})}
      if(p==="/api/nearby")return route.fulfill({json:{stop:null,stops:[],routes:[],places:[],open_places:[],life_places:[],events:[],local_events:[],changes:[],life:null,checked_at:new Date().toISOString()}});
      if(p==="/api/places")return route.fulfill({json:{}});
      return route.fulfill({status:503});
    });
    const canvas=page.locator(".map-canvas canvas").first();
    const card=page.locator("button.map-post");
    const prefix=venues ? width+"-"+targets.indexOf(post) : width;
    const shot=name=>page.screenshot({path:out+"/"+prefix+"-"+name+".png",animations:"disabled"});
    const zoom=async steps=>{
      await page.mouse.move(width/2,440);
      for(let i=0;i<Math.abs(steps);i++)await page.mouse.wheel(0,steps>0?-100:100);
    };
    try{
      await page.goto(root.href,{waitUntil:"domcontentloaded"});
      await page.locator(".home-clay-marker.home").waitFor({timeout:40000});
      // The mobile camera already starts at neighbourhood scale. The
      // desktop zoom would push this fixture out of the 320px focus area.
      const ticks=width<=430?0:5;
      if(ticks)await zoom(ticks);
      await card.waitFor();
      assert.equal(await card.count(),1);
      assert.equal(await card.getAttribute("data-post"),post.id);
      assert.ok((await card.getAttribute("aria-label")).includes(post.title));
      if(await card.evaluate(b=>b.classList.contains("compact"))) {
        assert.ok((await card.locator("strong").textContent()).length>0);
        assert.ok((await card.boundingBox()).height>=44);
      } else assert.equal(await card.locator("strong").textContent(),post.title);
      if (post.title.includes("취소")) {
        const clipped=await card.locator("strong").evaluate(el=>el.scrollHeight>el.clientHeight+1);
        assert.equal((await card.locator("small").innerText()).startsWith("취소"),clipped);
        if (midnight)assert.equal(clipped,true);
      }
      const overlaps=await card.evaluate(button=>{
        const box=button.getBoundingClientRect();
        const peers=document.querySelectorAll(".map-sign,.home-clay-marker,.home-dock,.daily-brief,.home-chip,.traffic-controls");
        return [...peers].filter(el=>{
          const r=el.getBoundingClientRect();
          return r.width && r.height && r.left<box.right && box.left<r.right && r.top<box.bottom && box.top<r.bottom;
        }).map(el=>el.className);
      });
      assert.deepEqual(overlaps,[]);
      await shot("01-card");
      if(venues){
        if(width<=430)await card.tap();else await card.press("Enter");
        assert.equal(await page.locator(".local-post a").getAttribute("href"),post.url);
        assert.equal(await page.locator(".local-post h2").textContent(),post.title);
        assert.deepEqual(reads,[""]);
        assert.deepEqual(errors,[]);
        console.log(width,post.name,"one card, open original, no overlap or location query");
        continue;
      }
      if(midnight){
        await page.clock.fastForward(10*60*1000);
        await card.waitFor({state:"detached"});
        assert.deepEqual(reads,[""]);
        assert.deepEqual(errors,[]);
        await shot("05-expired");
        console.log(width,"KST midnight expiry without a network refresh OK");
        continue;
      }
      await card.click();
      const detail=page.locator(".local-post");
      await detail.waitFor();
      assert.equal(await detail.locator("h2").textContent(),post.title);
      assert.equal(await detail.locator("a").getAttribute("href"),post.url);
      assert.ok((await detail.innerText()).includes(post.date));
      await card.waitFor({state:"hidden"});
      await shot("02-detail");
      await page.locator(".sheet-close").first().click();
      await card.waitFor();
      await page.mouse.move(width*.17,480);
      await page.mouse.down();
      await page.mouse.move(width*.17+45,475,{steps:4});
      await card.waitFor({state:"hidden"});
      await page.waitForTimeout(600);
      assert.equal(await card.count(),0,"card reappeared before pointer release");
      await shot("03-drag");
      await page.mouse.up();
      await canvas.focus();
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
      await page.keyboard.press("ArrowDown");
      await page.waitForTimeout(850);
      assert.equal(await card.count(),0,"old post still shown after leaving the area");
      await page.keyboard.press("Home");
      if(ticks)await zoom(ticks);
      await card.waitFor();
      await zoom(-4);
      await card.waitFor({state:"hidden"});
      await page.waitForTimeout(950);
      assert.equal(await card.count(),0,"card reappeared when zoomed out");
      await shot("04-far");
      assert.deepEqual(reads,[""]);
      assert.deepEqual(errors,[]);
      console.log(width,"detail, drag and zoom verified",out);
    }catch(e){
      await shot("error");
      console.error(width,post.name,e.message,reads,errors,await page.locator(".map-labels").innerText());
      failures.push([width,post.name]);
    }finally{await page.close()}
  }
}finally{await browser.close()}
assert.deepEqual(failures,[]);
