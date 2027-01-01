// node scripts/check-stop-scene.mjs http://localhost:3461 [/tmp/osansrc]
// Only local app + static terrain are requested. All stops, predictions,
// service times and route shapes below are invented regression fixtures.
import assert from "node:assert/strict";
import {join} from "node:path";
import {chromium} from "playwright-core";

const base=new URL(process.argv[2] || "http://localhost:3000");
assert.ok(["localhost","127.0.0.1","[::1]"].includes(base.hostname));
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const home={name:"우리집",address:"경기도 오산시",dong:"중앙동",lat:37.149,lon:127.077};
const line={id:"GGB990000001",route_no:"9901",is_village:false,running:0};
const modes=["home","register","city","city-mobile"];
try {
 for (const mode of modes) {
  const touch=mode!=="city", mobileCity=mode==="city-mobile";
  const center=mode==="home"?home:mobileCity?{lat:37.16,lon:127.055}:touch?{lat:37.15486,lon:127.07554}:{lat:37.1575,lon:127.06486};
  const platform=(i,right,forward)=>({
    name:i<3?"테스트광장":"멀리공원",station_id:String(990000000+i),station_no:String(89000+i),
    lat:center.lat+(.913*forward-.408*right)/110540,lon:center.lon+(.913*right+.408*forward)/88500,
    routes:[line],direction:["","가상도서관","가상극장","가상수영장"][i],
  });
  const stops=mobileCity ? [platform(1,280,140),platform(2,420,140),platform(3,1450,140)]
    : [platform(1,-98,52),platform(2,111,-62),platform(3,1070,46)];
  const p=await browser.newPage({viewport:{width:touch?390:1280,height:touch?844:800},
    serviceWorkers:"block",timezoneId:"Asia/Seoul",hasTouch:touch,isMobile:touch,reducedMotion:"reduce"});
  const errors=[],queries=[];
  p.on("pageerror",e=>errors.push(e.message));
  if(mode==="home")await p.addInitScript(point=>localStorage.setItem("osan-home",JSON.stringify(point)),home);
  p.setDefaultTimeout(11000);
  const shot=async label=>{if(process.argv[3]) await p.screenshot({path:join(process.argv[3],"stops-"+base.port+"-"+mode+"-"+label+".png")});};
  const tap=el=>touch?el.tap():el.click();
  await p.route("**/*", async r=>{
   const url=new URL(r.request().url()),path=url.pathname;
   if(url.origin!==base.origin) return r.abort();
   if(r.request().method()==="GET"&&(!path.startsWith("/api/")||path.startsWith("/api/data/")))return r.continue();
   const json=value=>r.fulfill({json:value});
   const now=new Date().toISOString();
   if(path==="/api/bus-stops")return json({stops,other_stops:[],collected_at:now});
   if(path==="/api/nearby")return json({stop:stops[0],stops:stops.slice(0,2),routes:[line],places:[],open_places:[],
     life_places:[],events:[],local_events:[],changes:[],life:null,checked_at:now});
   if(path==="/api/arrivals"){
     const id=url.searchParams.get("stationId"),s=stops.find(s=>s.station_id===id);
     queries.push(id);
     if(!s)return r.fulfill({status:404});
     return json({station_id:id,status:"ok",checked_at:now,schedule_day:"모의",schedule_at:now,
       timetable_url:"https://gbis.go.kr/",arrivals:[{route_name:line.route_no,next_stop:s.direction,predict_min:"7",remain_stops:"3"}],
       routes:[{...line,next_stop:s.direction,origin:"테스트기점",first:"05:15",last:"22:15"}]});
   }
   if(path==="/api/buses")return json({mode:"live",collected_at:now,stale:false,hide_positions:false,buses:[],routes:[line]});
   if(path==="/api/bus-route")return json({...line,start:"가상기점",end:"가상종점",
      stops:stops.map(s=>({...s,gbis_station_id:s.station_id,in_osan:true}))});
   if(path==="/api/places")return json({});
   return r.fulfill({status:503});
  });
  try {
   await p.goto(new URL(mode.startsWith("city")?"/map":"/",base).href,{waitUntil:"domcontentloaded"});
   const canvas=p.locator("canvas.map-canvas");
   await canvas.waitFor({timeout:30000});
   await p.locator(".map-status").waitFor({state:"detached",timeout:30000});
   if(!touch){await p.mouse.move(800,560);for(let i=0;i<21;i++)await p.mouse.wheel(0,-120);}
   if(mobileCity) for(let i=0;i<8;i++) await tap(p.getByRole("button",{name:"확대",exact:true}));
   const marker=s=>p.locator('[data-stop="stop:'+s.station_id+'"]');
   const panel=p.locator(".bus-panel");
   const detail=async s=>{
     await p.locator('.bus-panel[data-station-id="'+s.station_id+'"] .bus-eta').waitFor();
     const eta=await panel.locator(".bus-eta").innerText();
     assert.ok(eta.includes(s.direction)&&eta.includes("7분 후"),eta);
     assert.match(await panel.innerText(),/05:15/);
     assert.ok(queries.includes(s.station_id));
   };
   const close=async()=>{
     await tap(p.locator(".detail-sheet .sheet-close"));
     await panel.waitFor({state:"detached"});
   };
   if(mode!=="home")await marker(stops[0]).waitFor();else await p.locator(".home-clay-marker.home").waitFor();
   await shot("before");

   if(touch&&!mobileCity){
     // The invented stop is 98 m left and 52 m forward. Aim at the clay
     // roof itself at 390x844 (below the optional station label).
     // The registration card now reserves space below the canvas. The
     // saved-home map continues to extend behind the bottom navigation.
     const roof=mode==="register" ? {x:108,y:301} : {x:75,y:396};
     await p.waitForFunction(({x,y})=>document.elementFromPoint(x,y)?.tagName==="CANVAS",roof);
     await p.touchscreen.tap(roof.x,roof.y);
   } else await tap(marker(stops[0]));
   await detail(stops[0]);await shot("arrival");
   if(mobileCity){
     const selected=p.locator("[data-stop].selected-place");
     await selected.waitFor();
     // ResizeObserver may apply the sheet inset on a later paint.
     await p.waitForFunction(()=>{
       const label=document.querySelector("[data-stop].selected-place")?.getBoundingClientRect();
       const sheet=document.querySelector(".detail-sheet")?.getBoundingClientRect();
       return label && sheet && label.top>0 && label.bottom+18<sheet.top;
     },null,{timeout:4500});
     await shot("visible");
     // Keyboard focus on an already selected stop must change its ring.
     const ring=()=>selected.evaluate(el=>{
       const style=getComputedStyle(el);
       return [style.outline,style.outlineOffset,style.boxShadow];
     });
     const before=await ring();
     await p.keyboard.press("Tab");
     await selected.focus();
     assert.ok(await selected.evaluate(el=>el.matches(":focus-visible")));
     const after=await ring();
     assert.notEqual(after[0],before[0],"Keyboard outline should differ from selection");
     assert.notEqual(after[2],before[2],"Focus ring needs a contrasting halo over the map");
     await shot("keyboard");
     await close();
     console.log(mode,"ok",queries);
     assert.deepEqual(errors,[]);
     continue;
   }
   await tap(panel.locator('[data-station-id="'+stops[1].station_id+'"]'));
   await detail(stops[1]);
   await close();
   await canvas.focus();
   // Thirteen keyboard pans at this zoom move the camera 1,170 m,
   // leaving the original 900 m neighbourhood behind.
   for(let i=0;i<13;i++)await p.keyboard.press("ArrowRight");
   await marker(stops[2]).waitFor();
   await shot("far");
   await tap(marker(stops[2]));
   await detail(stops[2]);await shot("far-panel");
   assert.equal(await panel.locator('[data-station-id="'+stops[0].station_id+'"]').count(),0);
   await close();
   if(!touch){
    const select=p.locator(".map-route-select");
    await select.selectOption(line.id);
    await p.locator(".map-detail").filter({hasText:"가상종점"}).waitFor();
    await shot("route");
    await tap(marker(stops[2]));
    await detail(stops[2]);await shot("route-panel");
    assert.equal(await p.locator(".map-detail:visible").count(),0);
    assert.equal(await p.getByRole("button",{name:"닫기",exact:true}).count(),1);
    await close();await shot("route-return");
    await p.locator(".map-detail").filter({hasText:"가상종점"}).waitFor();
    assert.equal(await select.inputValue(),line.id);
   }
   assert.deepEqual(errors,[]);
   console.log(mode,"ok",queries);
  }catch(e){console.error(mode,e.message.slice(0,470),errors,queries);await shot("failed");process.exitCode=1;}
  finally {await p.close();}
 }
} finally {await browser.close();}
