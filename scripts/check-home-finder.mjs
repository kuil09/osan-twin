// node scripts/check-home-finder.mjs http://localhost:3000 [webkit]
// Browser-only synthetic fixes. Never request the test machine's real location.
import assert from "node:assert/strict";
import {mkdir,readFile} from "node:fs/promises";
import {chromium,webkit} from "playwright-core";

const url=process.argv[2] || "http://localhost:3000";
const useWebKit=process.argv[3]==="webkit";
const out=process.env.SHOT_DIR;
if(out) await mkdir(out,{recursive:true});
const browser=useWebKit ? await webkit.launch() :
  await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const data=JSON.parse(await readFile(new URL("../src/lib/home-addresses.json",import.meta.url),"utf8"));
const road=data.rows.find(p=>p.road==="경기대로 107");
const point={latitude:37.159429,longitude:127.076737,accuracy:19.5};
const page=await browser.newPage({viewport:{width:393,height:690},timezoneId:"Asia/Seoul",
  locale:"ko-KR",isMobile:true,hasTouch:true,reducedMotion:"reduce"});
const errors=[],requests=[],nearby=[];
page.on("pageerror",e=>errors.push(e.message));
page.on("request",req=>{
  const location=new URL(req.url());
  requests.push(decodeURIComponent(req.url())+" "+(req.postData()||""));
  if (["/api/nearby","/api/neighborhood"].includes(location.pathname)) nearby.push(req);
});
page.setDefaultTimeout(22000);
const field=page.locator(".finder-field input");
const search=page.locator(".home-search");
const gps=page.locator(".home-locate");
const preview=page.locator(".register-preview");
const save=page.locator(".register-sheet .home-save");
const target=page.locator(".home-target");
const ready=async()=>{await page.locator(".register-sheet .home-save:enabled").waitFor();await target.waitFor()};
const stored=()=>page.evaluate(()=>JSON.parse(localStorage.getItem("osan-home")));
const shot=async name=>{
  if(!out)return;
  await page.waitForTimeout(200);
  await page.screenshot({path:out+"/"+name+".png",animations:"disabled"});
};
const mock=async (response)=>page.evaluate(response=>{
  const request=window.testLocations.at(-1);
  if("code" in response) request.reject(response);
  else request.resolve({coords:response});
},response);
const query=async value=>{
  await search.click();
  await field.waitFor();
  assert.equal(await field.evaluate(el=>el===document.activeElement),true);
  await field.fill(value);
};
const result=name=>page.locator(".home-result").filter({hasText:name}).first();
const visible=async el=>{
  await el.waitFor();
  assert.ok(await el.evaluate(e=>{
    const b=e.getBoundingClientRect();
    return b.left>=-1 && b.right<=innerWidth+1 && b.top>=-1 && b.bottom<=innerHeight+1 &&
      e.contains(document.elementFromPoint(b.left+b.width/2,b.top+b.height/2));
  }),"covered "+await el.innerText());
};
const measured=async()=>{
  const geometry=await page.evaluate(()=>{
    const rect=s=>document.querySelector(s).getBoundingClientRect();
    const icon=rect(".home-target"),map=rect(".register-map .map-wrap");
    const sheet=rect(".register-sheet"),controls=rect(".home-finder");
    return [Math.abs((icon.right+icon.left-map.right-map.left)/2),
      Math.abs(icon.bottom-(map.top+map.bottom)/2),icon.top-controls.bottom,
      sheet.left>=map.right-1 ? 100 : sheet.top-icon.bottom,
      Array.from(document.querySelectorAll(".register-sheet,.register-bar,.register-actions,.home-finder,.finder-dialog,.traffic-controls"))
        .filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.className)];
  });
  assert.ok(geometry[0]<1 && geometry[1]<1 && geometry[2]>=0 && geometry[3]>0,JSON.stringify(geometry));
  assert.deepEqual(geometry[4],[]);
  const actions=page.locator(".register-actions:has(.pay-open)");
  if (await actions.count()) {
    assert.equal(await actions.locator("button").count(),6);
    assert.ok(await actions.evaluate(el=>Array.from(el.querySelectorAll("button")).every(button=>
      button.clientWidth>=42 && button.offsetHeight>=44 && button.scrollWidth<=button.clientWidth+1) &&
      el.getBoundingClientRect().top>=document.querySelector(".register-privacy").getBoundingClientRect().bottom));
    await visible(actions.locator(".pay-open"));
  }
  for(const el of [gps,search,save,page.locator(".traffic-controls button").first()]) await visible(el);
};
async function edit() {
  await page.locator(".home-chip .edit-house").click();
  await ready();
}
try {
  await page.addInitScript(()=>{
    window.testLocations=[];
    Object.defineProperty(navigator,"geolocation",{configurable:true,value:{
      getCurrentPosition(resolve,reject,options){ window.testLocations.push({resolve,reject,options}); }
    }});
  });
  await page.goto(url,{waitUntil:"domcontentloaded"});
  await ready();
  await page.evaluate(()=>document.querySelector("nextjs-portal")?.remove());
  await page.waitForTimeout(450);
  assert.equal(await page.evaluate(()=>window.testLocations.length),0);
  for(const [width,height] of [[320,480],[320,568],[355,620],[360,565],[375,667],[393,680],[430,810],[460,360],[568,320],[620,380],[680,392],[800,358],[844,390],[820,560],[1024,768],[1280,800],[393,690]]) {
    await page.setViewportSize({width,height});
    await page.waitForTimeout(180);
    await measured();
    await shot("register-"+width+"x"+height);
  }
  const initial=await preview.locator("strong").innerText();
  console.log("map centre, controls, consent OK");
  for(const [response,word] of [[{code:1},"접근"],[{code:2},"알 수"],[{code:3},"시간"],
    [{latitude:37.5665,longitude:126.978},"밖"],[{latitude:NaN,longitude:0},"알 수"]]){
    await gps.click();
    await preview.getByText(/현재 위치를 찾고/).waitFor();
    assert.ok(await save.isDisabled());
    await mock(response);
    await preview.getByText(new RegExp(word)).waitFor();
    assert.equal(await preview.locator("strong").innerText(),initial);
    assert.equal(await stored(),null);
    assert.ok(await save.isDisabled());
    if(response.code===1) await shot("denied");
  }
  await gps.click();await gps.click();await mock(point);
  assert.equal(await preview.locator("strong").innerText(),initial);
  await gps.click();await mock(point);
  await preview.getByText(/예상 오차 20m/).waitFor();
  await shot("gps");
  assert.equal(await stored(),null);
  const count=await page.evaluate(()=>window.testLocations.length);
  await query("입력내용비공개91275");
  await page.getByText("일치하는 주소나 아파트가 없어요.").waitFor();
  assert.ok(!await page.evaluate(()=>JSON.stringify(history.state).includes("91275") || JSON.stringify(localStorage).includes("91275")));
  await page.goBack();
  await field.waitFor({state:"hidden"});
  assert.equal(await search.evaluate(el=>document.activeElement===el),true);
  await page.goForward();
  await page.waitForFunction(()=>!history.state?.osanHomeFinder);
  assert.equal(await field.count(),0);
  await query("푸르지오");
  await result("대우푸르지오").waitFor();
  await shot("apt");
  await field.press("ArrowDown");
  assert.equal(await page.evaluate(()=>document.activeElement.className),"home-result");
  await page.keyboard.press("Escape");
  await field.waitFor({state:"hidden"});
  await preview.getByText(/예상 오차/).waitFor();
  assert.equal(count,await page.evaluate(()=>window.testLocations.length));
  console.log("permission, timeout, out of bounds, invalid, cancel, focus and back/forward OK");
  await gps.click();
  await query("경기도 오산시 경기대로 107");
  await result("경기대로 107").waitFor();
  await page.setViewportSize({width:393,height:334});
  await visible(result("경기대로 107"));
  await shot("keyboard");
  await result("경기대로 107").click();
  await page.setViewportSize({width:393,height:690});
  await field.waitFor({state:"hidden"});
  await mock(point); // Older GPS callback must not replace a newer search result.
  await preview.locator("strong").getByText("경기대로 107").waitFor();
  await shot("road");
  // The exposed canvas can be dragged under a separate public panel.
  // Closing it must restore the selected address, verified by asking the
  // canvas to publish its centre again with a single stationary gesture.
  await page.locator(".video-open").click();
  await page.locator(".detail-sheet").waitFor();
  await page.mouse.move(185,130);
  await page.mouse.down();
  await page.mouse.move(242,155,{steps:6});await page.mouse.up();
  await page.locator(".detail-sheet .sheet-close").click();
  await ready();
  await page.waitForTimeout(350);
  const center=await target.boundingBox();
  await page.mouse.click(center.x+center.width/2,center.y+center.height);
  await page.waitForTimeout(180);
  assert.equal(await preview.locator("strong").innerText(),"경기대로 107");
  assert.equal(await stored(),null);
  assert.equal(nearby.length,0);
  assert.ok(!requests.some(value=>/91275|37\.159429|127\.076737|푸르지오|경기대로 107/.test(value)));
  assert.equal(await page.evaluate(()=>location.hash+location.search),"");
  await save.click();
  await page.locator(".home-chip").waitFor();
  const saved=await stored();
  assert.deepEqual(saved,{lat:road.lat,lon:road.lon,name:road.road,address:road.lot,dong:road.dong});
  assert.ok(nearby.every(req=>req.method()==="POST" && !req.url().includes("?")));
  assert.equal(await search.count(),0);
  await page.reload({waitUntil:"domcontentloaded"});
  await page.locator(".home-chip strong").getByText("경기대로 107").waitFor();
  await page.setViewportSize({width:1280,height:800});
  await edit();
  await preview.locator("strong").getByText("경기대로 107").waitFor();
  await query("원동 826-1");
  await result("대우푸르지오").click();
  await preview.getByText("대우푸르지오").waitFor();
  await shot("edit");
  // The registration view was mounted at a wide breakpoint. Narrowing it
  // must never reveal the layer drawer from the standalone city map.
  await page.setViewportSize({width:320,height:568});
  await measured();
  assert.equal(await page.locator(".map-tools:visible").count(),0);
  await page.setViewportSize({width:393,height:690});
  assert.deepEqual(await stored(),saved);
  await gps.click();
  await page.locator(".register-actions .edit-house").click();
  await page.locator(".home-chip").waitFor();
  await mock(point);
  assert.deepEqual(await stored(),saved);
  console.log("late response, no pre-save transfer, explicit save, reload and edit cancellation OK");
  await edit();
  await gps.click();await mock(point);
  await preview.getByText(/예상 오차/).waitFor();
  await gps.click();
  const rect=await target.boundingBox();
  const x=rect.x+rect.width/2,y=rect.y+rect.height;
  await page.mouse.move(x,y);await page.mouse.down();
  await page.mouse.move(x-48,y+24,{steps:7});
  await page.mouse.up();
  await mock({latitude:37.5665,longitude:126.978});
  await page.waitForTimeout(300);
  assert.doesNotMatch(await preview.innerText(),/예상 오차|현재 위치/);
  assert.ok(await save.isEnabled());
  await save.click();
  await page.locator(".home-chip").waitFor();
  const adjusted=await stored();
  const distance=Math.hypot((adjusted.lon-point.longitude)*88500,(adjusted.lat-point.latitude)*111000);
  assert.ok(distance>1 && distance<300,"pin must be adjusted, difference "+distance);
  await edit();await gps.click();await mock(point);
  await preview.getByText(/예상 오차/).waitFor();
  await save.click();
  await page.locator(".home-chip").waitFor();
  const last=await stored();
  assert.equal(last.lat,point.latitude);
  assert.equal(last.lon,point.longitude);
  assert.equal(Object.hasOwn(last,"accuracy"),false);
  await edit();
  await page.evaluate(()=>Object.defineProperty(navigator,"geolocation",{value:undefined}));
  await gps.click();
  await preview.getByText(/이 브라우저/).waitFor();
  await query("운암주공2");await result("운암주공2단지").click();await ready();
  assert.deepEqual(await stored(),last);
  assert.deepEqual(errors,[]);
  console.log("manual adjustment, explicit GPS save, unsupported fallback OK");
} catch(error) {
  await shot("failed");
  console.log(errors,(await page.locator("body").innerText()).slice(-430));
  throw error;
} finally {await browser.close()}
