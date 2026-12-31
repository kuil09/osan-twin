// node --experimental-strip-types scripts/check-bus-dates.mjs http://localhost:3380
// Use only a local build; intercept all live endpoints before opening the page.
// The fixture combines real static timetables with synthetic, zero-cost arrivals.
import {chromium} from "playwright-core";
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
registerHooks({resolve(id,c,n){if(id.endsWith(".json"))return {...n(id,c),importAttributes:{type:"json"}};if(id.startsWith("@/"))return n(new URL("../src/"+id.slice(2)+".ts",import.meta.url).href,c);return n(id,c)}});
const {stationTimetable}=await import("../src/lib/live/bus-schedule.ts");
const {loadRelayStops}=await import("../src/lib/osan-stops.ts");
const stops=(await loadRelayStops()).stops.filter(s=>["223000267","223000268"].includes(s.station_id)).reverse().map((s,i)=>({...s,dist_m:i*44}));
const local=new URL(process.argv[2]??"http://localhost:3000");
assert.ok(["localhost","127.0.0.1","[::1]"].includes(local.hostname),"Local build required");
const base=local.origin;
let now=new Date('2026-12-31T20:30:00+09:00');
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try {
const page=await browser.newPage({viewport:{width:390,height:844},timezoneId:"Asia/Seoul",reducedMotion:"reduce",serviceWorkers:"block"});
page.setDefaultTimeout(8200);
const errors=[];page.on('pageerror',e=>errors.push(e.message));
await page.clock.setFixedTime(now);
await page.addInitScript(({lat,lon})=>localStorage.setItem("osan-home",JSON.stringify({name:"우리집",address:"경기도 오산시",dong:"대원1동",lat,lon})),stops[0]);
const queries=[];
let hold=false;
const fallback=[];
await page.route("**/*",async route=>{
  const req=route.request(),url=new URL(req.url()),p=url.pathname;
  if(url.origin!==base)return route.abort();
  if(req.method()==="GET"&&(!p.startsWith("/api/")||p.startsWith("/api/data/")))return route.continue();
  const json=value=>route.fulfill({json:value});
  if(p==="/api/bus-stops")return route.continue();
  if(p==="/api/nearby")return json({stop:stops[0],stops,routes:stops[0].routes.slice(0,3),places:[],open_places:[],life_places:[],events:[],local_events:[],changes:[],life:null,checked_at:now.toISOString()});
  if(p==="/api/arrivals"){
    const id=url.searchParams.get("stationId");
    if(url.searchParams.get("only")==="timetable"){
      fallback.push(id);
      return json({station_id:id,status:"unavailable",checked_at:null,arrivals:[],...await stationTimetable(id,now,true)});
    }
    queries.push(id);
    if(hold) return;
    return json({station_id:id,status:id==="223000268"?"ok":"limited",checked_at:now.toISOString(),arrivals:id==="223000268"?[{route_id:"GGB223000008",route_name:"7",predict_min:"3",remain_stops:"2",next_stop:"오산마을.한국마트",destination:"오산역"}]:[],...await stationTimetable(id,now,true,false)});
  }
  if(p==="/api/buses")return json({mode:"snapshot",buses:[],routes:[],stale:true,hide_positions:true});
  if(p==="/api/places")return json({});
  return route.fulfill({status:503});
});
await page.goto(base,{waitUntil:'domcontentloaded'});
const button=name=>page.getByRole('button',{name,exact:true});
const panel=page.locator(".bus-panel");
await button("내일 준비").click();
await page.setViewportSize({width:320,height:844});
await button("내일 버스 시간표").waitFor();
assert.ok(await page.locator('.brief-links').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
await button("아침 출발").click();
await page.locator(".brief-main").filter({hasText:"3분 후"}).click();
assert.match(await panel.innerText(),/3분 후[\s\S]*평일[\s\S]*22:15/);
const shot=async name=>{
  if(process.env.SHOT_DIR)await page.screenshot({path:process.env.SHOT_DIR+"/bus-"+name+".png"});
};
assert.match(await panel.locator(".bus-switch").first().innerText(),/7번[\s\S]*3분 후/);
await shot("start");
await panel.locator(".bus-eta button.bus-line").click();
const path=panel.locator(".bus-journey").filter({hasText:"오산마을.한국마트"});
await path.locator(".journey-via").first().waitFor();
assert.match(await path.locator(".journey-board").innerText(),/24380[\s\S]*3분/);
assert.match(await path.locator(".journey-next").innerText(),/오산마을.한국마트/);
assert.match(await path.locator(".journey-before").innerText(),/원동푸르지오후문/);
await page.waitForFunction(()=>document.activeElement.classList.contains("bus-route-toggle"));
await shot("next");
await path.getByRole("button",{name:/경유/}).click();
assert.equal(await path.locator(".journey-via ol li").count(),2);
await shot("more");
await panel.locator(".bus-return").click();
await panel.locator(".bus-shortcuts button").filter({hasText:/^53$/}).click();
await panel.locator('.bus-journey[aria-label="53번 진행 방향"]').waitFor();
assert.equal(await panel.locator(".journey-board").getByText("3분 후").count(),0);
await page.locator('.sheet-close').click();
await button("내일 준비").click();
await button("내일 버스 시간표").click();
await panel.locator("h3").filter({hasText:"공휴일"}).waitFor();
assert.doesNotMatch(await panel.innerText(),/3분 후|22:15|곧 도착/);
for(const width of [320,390,1280]) {
 await page.setViewportSize({width,height:844});
 const state=await panel.evaluate(el=>[el.scrollWidth<=el.clientWidth+1,Array.from(el.querySelectorAll('.bus-dates button,.bus-picker button,.bus-line')).every(n=>n.scrollWidth<=n.clientWidth+1)]);
 console.log("width",width,state);assert.deepEqual(state,[true,true]);
}
await button("오늘 도착·운행표").click();
assert.match(await panel.innerText(),/3분 후[\s\S]*평일[\s\S]*22:15/);
await button("내일 운행표").click();
assert.deepEqual(queries,["223000268"]);
await panel.locator('.bus-picker button').first().click();
await panel.locator('.bus-picker button[data-station-id="223000267"]').click();
await panel.locator("h3").filter({hasText:"공휴일"}).waitFor();
assert.doesNotMatch(await panel.innerText(),/3분 후|22:15|곧 도착|한도/);
await button("오늘 도착·운행표").click();
assert.match(await panel.innerText(),/경기버스에서 도착 시간 보기[\s\S]*평일/);
await button("내일 운행표").click();
now=new Date("2027-01-01T00:00:02+09:00");
await page.clock.setFixedTime(now);
await page.evaluate(()=>window.dispatchEvent(new Event("pageshow")));
await panel.locator('.bus-dates button[aria-pressed=true]').filter({hasText:"오늘"}).waitFor();
assert.match(await panel.innerText(),/신정 공휴일/);
assert.deepEqual(queries,["223000268","223000267"]);
assert.deepEqual(errors,[]);
hold=true;
await panel.locator('.bus-picker button').first().click();
await panel.locator('.bus-picker button[data-station-id="223000268"]').click();
await panel.getByText("도착 시간을 조회하고 있어요.").waitFor();
assert.ok(await panel.locator('.bus-check').isVisible());
await panel.locator('h3').filter({hasText:"신정 공휴일"}).waitFor();
await button("내일 운행표").click();
await panel.locator('h3').filter({hasText:"토요일"}).waitFor();
await button("오늘 도착·운행표").click();
await panel.getByText(/도착 시간을 불러오지 못했어요/).waitFor({timeout:14000});
assert.match(await panel.innerText(),/경기버스에서 도착 시간 보기[\s\S]*신정 공휴일/);
assert.deepEqual(queries,["223000268","223000267","223000268"]);
assert.equal(fallback.filter(id=>id==="223000268").length,2); // once per service day
assert.ok(fallback.includes("223000267"));
assert.deepEqual(errors,[]);
console.log("PASS slow arrival deadline, stored timetable, no duplicate live requests");
console.log("PASS tomorrow, today, limited, platform switch, midnight",queries);
}finally{await browser.close()}
