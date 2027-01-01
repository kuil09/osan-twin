// node scripts/check-home-pins.mjs http://localhost:3000
// Read the deployed public station index and scene, keep arrival requests local.
import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright-core";
const root=new URL(process.argv[2] || "http://localhost:3000");
assert.ok(["localhost","127.0.0.1","osan-twin.vercel.app"].includes(root.hostname));
const out=process.env.SHOT_DIR || "/tmp/osan-home-pins";
await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const home={name:"대우푸르지오",lat:37.137443,lon:127.082288,dong:"대원2동",address:"남부대로 411-15 (원동)"};
const ids=["223000267","223000268"];
const errors=[];
const storage="osan-home-pins";
const readPins=page=>page.evaluate(k=>JSON.parse(localStorage.getItem(k)??"[]"),storage);
try {
  const response=await browser.newContext().then(async context=>{
    try {return await (await context.request.get(new URL("/api/bus-stops",root).href)).json()}
    finally {await context.close()}
  });
  assert.equal(response.stops.length,430);
  assert.equal(response.other_stops.length,22);
  const all=[...response.stops,...response.other_stops];
  const byId=new Map(all.map(s=>[s.station_id,s]));
  const remote=response.stops.filter(s=>s.lat>37.18).sort((a,b)=>b.lat-a.lat)[0];
  const terminal=response.other_stops.find(s=>s.boarding==="terminal");
  assert.ok(remote && terminal && byId.size===452);
  for(const width of (process.env.WIDTHS || "390,1280,320").split(",").map(Number)){
    const page=await browser.newPage({viewport:{width,height:width===320?640:844},timezoneId:"Asia/Seoul",serviceWorkers:"block",reducedMotion:"reduce"});
    page.setDefaultTimeout(18000);
    const live=[],feeds=[];
    page.on("pageerror",err=>errors.push(err.message));
    page.on("request",request=>{
      const url=new URL(request.url());
      if (url.pathname==="/api/bus-stops" || url.pathname==="/api/local-posts") feeds.push(url.pathname+url.search);
    });
    await page.route("**/api/arrivals?*",r=>{
      const url=new URL(r.request().url());
      const id=url.searchParams.get("stationId");
      assert.ok(byId.has(id) && !byId.get(id).boarding);
      // Static route lists are separately cacheable. They never call GBIS.
      if(url.searchParams.get("only")==="timetable") return r.continue();
      live.push(id);
      return r.fulfill({json:{station_id:id,checked_at:new Date().toISOString(),status:"ok",
        arrivals:[{route_name:"7",predict_min:id===ids[0]?"8":"4",next_stop:byId.get(id).direction}],routes:[]}});
    });
    await page.addInitScript(h=>{
      if(!sessionStorage.getItem("once")){localStorage.setItem("osan-home",JSON.stringify(h));sessionStorage.setItem("once","1")}
    },home);
    const shot=async name=>{
      await page.screenshot({path:out+"/"+width+"-"+name+".png",animations:"disabled"});
      const overflow=await page.evaluate(()=>[...document.querySelectorAll(".topbar,.home-sheet,.home-chip,.daily-brief,.home-dock,.register-actions,.pin-list,.bus-panel,.civic-feed")].filter(n=>n.offsetWidth && n.scrollWidth>n.clientWidth+1).map(n=>[n.className,n.scrollWidth,n.clientWidth]));
      assert.deepEqual(overflow,[]);
    };
    const click=name=>page.getByRole("button",{name,exact:true}).first().click();
    const pinPage=page.locator(".pin-sheet");
    const row=key=>pinPage.locator('[data-place="'+key+'"]');
    const pin=key=>row(key).locator(".pin-button");
    const open=key=>row(key).locator(".pin-open").click();
    const bus=id=>page.locator('.bus-panel[data-station-id="'+id+'"]');
    const back=()=>page.locator(".sheet-back").first().click();
    const close=()=>page.locator(".sheet-close").first().click();
    const menu=()=>page.locator(".saved-shortcut").click();
    const waitPins=()=>pinPage.locator(".pin-tabs").waitFor();
    try{
      await page.goto(root.href,{waitUntil:"domcontentloaded"});
      await page.locator(".home-clay-marker.home").waitFor({timeout:38000});
      await click("아침 출발");
      await page.locator(".brief-main").filter({hasText:/푸르지오/}).waitFor();
      await page.locator(".brief-stops").filter({hasText:"48곳"}).waitFor();
      const second=page.locator(".brief-other");
      await second.filter({hasText:"24471"}).waitFor();
      assert.ok((await second.innerText()).includes("성호중고등학교"));
      await shot("01-home");
      await second.click();
      await bus("223000273").waitFor();
      await close();
      console.log(width,"stop labels",await page.locator("[data-stop]").allTextContents());
      await page.locator(".brief-stops").click();
      await waitPins();
      await row("stop:"+remote.station_id).waitFor({state:"attached"});
      assert.equal(await pinPage.locator(".pin-row").count(),452);
      for(let i=0;i<2;i++){
        const key="stop:"+ids[i];
        assert.ok((await row(key).innerText()).includes(byId.get(ids[i]).station_no));
      }
      await shot("02-all");
      const count=live.length;
      await pin("stop:"+ids[0]).click();
      await pin("stop:"+ids[1]).click();
      assert.deepEqual(await readPins(page),ids.map(id=>"stop:"+id));
      await open("stop:"+ids[1]);
      await bus(ids[1]).waitFor();
      await shot("03-other");
      const opposite=bus(ids[1]).locator('[data-station-id="'+ids[0]+'"]');
      await opposite.click();
      await bus(ids[0]).locator(".bus-eta").filter({hasText:"8분 후"}).waitFor();
      assert.equal(live.at(-1),ids[0]);
      assert.ok(live.length-count<=3);
      await back();
      await waitPins();
      await open("stop:"+remote.station_id);
      await bus(remote.station_id).locator(".bus-eta").waitFor();
      assert.equal(live.at(-1),remote.station_id);
      await bus(remote.station_id).locator(".pin-button").click();
      await back();
      await waitPins();
      await open("stop:"+terminal.station_id);
      await bus(terminal.station_id).waitFor();
      assert.ok(!live.includes(terminal.station_id));
      await back();
      await waitPins();
      await click("병의원·약국");
      const clinic=pinPage.locator('.pin-row[data-place^="clinic:"]').first();
      await clinic.waitFor();
      const key=await clinic.getAttribute("data-place");
      await open(key);
      await page.locator(".place-head .pin-button").click();
      await back();
      await pinPage.locator('.pin-tabs button').first().click();
      await open("site:osan-station");
      await page.locator(".site-panel .pin-button").click();
      await back();
      await waitPins();
      const saved=["stop:"+ids[0],"stop:"+ids[1],"stop:"+remote.station_id,key,"site:osan-station"];
      assert.deepEqual(await readPins(page),saved);
      await shot("04-saved");
      assert.equal(feeds.filter(x=>x==="/api/bus-stops").length,1);
      assert.ok(feeds.every(x=>!x.includes("?")));
      await close();
      await page.locator(".daily-brief").waitFor();
      await page.reload({waitUntil:"domcontentloaded"});
      await click("아침 출발");
      await page.locator(".brief-main").filter({hasText:byId.get(ids[0]).station_no}).waitFor();
      await menu();await waitPins();
      await row(key).locator(".pin-open:enabled").waitFor();
      await open("stop:"+ids[1]);await bus(ids[1]).waitFor();
      await bus(ids[1]).locator(".pin-button").click();
      await page.goBack();await waitPins();
      assert.deepEqual(await readPins(page),saved.filter(k=>k!=="stop:"+ids[1]));
      await open(key);
      await page.locator('.place-head .pin-button[aria-pressed="true"]').waitFor();
      await close();
      const dock=page.getByRole("navigation",{name:"동네 정보"});
      await dock.waitFor();
      await page.evaluate(()=>document.fonts.ready);
      const buttons=dock.locator("button");
      assert.deepEqual(await buttons.evaluateAll(nodes=>nodes.map(n=>[n.dataset.section,n.textContent.trim(),n.querySelector("img").getAttribute("src")])),[
        ["today","생활편의","/clay/home.png"],["news","일정·공지","/clay/today.png"],
        ["apply","일자리·지원","/clay/briefcase.webp"],["changes","공사·개발","/clay/development.png"],
        ["officials","시정·의정","/clay/assembly.webp"],
      ]);
      const dockFits=async()=>assert.deepEqual(await buttons.evaluateAll(nodes=>nodes.filter(n=>{
        const r=n.getBoundingClientRect();
        return r.width<44||r.height<44||r.x<0||r.right>innerWidth||n.scrollWidth>n.clientWidth+1;
      }).map(n=>n.dataset.section)),[]);
      await dockFits();
      await click("일자리·지원");
      await dock.locator('[data-section="apply"][aria-pressed="true"]').waitFor();
      await dockFits();
      await click("시정·의정");
      await dock.locator('[data-section="officials"][aria-pressed="true"]').waitFor();
      await page.locator(".civic-roles").waitFor();
      await shot("05-civic");
      await click("오산시장");
      await page.locator(".civic-channels").waitFor();
      await shot("06-mayor");
      await close();
      await page.evaluate(()=>localStorage.removeItem("osan-home"));
      await page.goto(root.href,{waitUntil:"domcontentloaded"});
      await page.locator(".register-sheet").waitFor();
      await menu();await waitPins();
      await open("stop:"+remote.station_id);
      const far=bus(remote.station_id);
      await far.waitFor();
      assert.doesNotMatch(await far.innerText(),/집에서 직선/);
      await close();await page.locator(".register-sheet").waitFor();
      await shot("07-register");
      await click("시정·의정");
      await page.waitForURL("**/#civic");
      await page.locator(".civic-roles").waitFor();
      await shot("08-public");
      await page.reload({waitUntil:"domcontentloaded"});
      await page.locator(".civic-roles").waitFor();
      await page.goto(new URL("/#pins",root).href,{waitUntil:"domcontentloaded"});
      await page.reload({waitUntil:"domcontentloaded"});
      await waitPins();
      await row("stop:"+remote.station_id).waitFor();
      await page.goto(new URL("/sources",root).href,{waitUntil:"domcontentloaded"});
      await page.locator(".home-storage summary").click();
      await click("고정 장소 4곳 삭제");
      await click("모두 고정 해제");
      assert.deepEqual(await readPins(page),[]);
      await page.locator(".home-storage [role=status]").filter({hasText:"고정한 장소를 지웠어요."}).waitFor();
      await page.goto(new URL("/#pins",root).href,{waitUntil:"domcontentloaded"});
      await waitPins();
      await page.locator('.saved-shortcut[aria-label="우리집 고정 장소 0곳"]').waitFor();
      assert.deepEqual(await readPins(page),[]);
      console.log(width,"deep links, PIN privacy removal OK");
      console.log(width,"452 platforms · directions · remote · terminal · 5 pins · reload · delete · civic dock · before registration OK");
    }catch(error){
      await page.screenshot({path:out+"/"+width+"-error.png"}).catch(()=>{});
      console.log("feed",feeds,"arrivals",live.slice(-12),"url",page.url(),"errors",errors.slice(-2));throw error;
    }finally{await page.close()}
  }
  assert.deepEqual(errors,[]);
}finally{await browser.close()}
