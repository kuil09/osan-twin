// node scripts/check-local-services.mjs http://localhost:3523 [--webkit]
// Test the real map and UI with static data, never call a live provider.
import assert from "node:assert/strict";
import {mkdir,readFile} from "node:fs/promises";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";

const origin=new URL(process.argv[2] ?? "http://localhost:3000").origin;
const live="https://osan-twin.vercel.app";
assert.ok(origin===live || ["localhost","127.0.0.1","[::1]"].includes(new URL(origin).hostname));
const out=process.env.SHOT_DIR;
if (out)await mkdir(out,{recursive:true});
const safari=process.argv.includes("--webkit");
const browser=safari ? await webkit.launch() : await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const errors=[], departures=[];
const button=(scope,name)=>scope.getByRole("button",{name,exact:true}).first();
const capture=(page,label)=>out && page.screenshot({path:join(out,label+".png")});
const fixture=async file=>JSON.parse(await readFile(new URL("../src/lib/local-services/"+file+".json",import.meta.url),"utf8"));
const [civic,daily,street]=await Promise.all(["civic","daily","street"].map(fixture));
const cases=[
  ["kiosk",18,"발급","등기사항증명서 발급"],
  ["charger",23,"충전","타이어 공기 주입"],
  ["inspection",daily.inspections.length,"자동차365","택시미터 검사"],
  ["care",daily.care.length,"정부24 온동네돌봄"],
  ["shelter",civic.shelters.length,"국민안전24"],
  ["yellow",street.yellow.length,"신호"],
  ["ice",street.ice.length,"결빙"],
  ["grit",street.grit.length,"제설함"],
];
const open=async(width,height,registered=false)=>{
  const page=await browser.newPage({viewport:{width,height},hasTouch:width<820,reducedMotion:"reduce",
    serviceWorkers:"block",locale:"ko-KR",timezoneId:"America/Los_Angeles"});
  page.setDefaultTimeout(14000);
  page.on("pageerror",err=>errors.push(err.message));
  await page.route("**/*",r=>{
    const req=r.request(),url=new URL(req.url());
    if(url.origin!==origin || req.method()!=="GET") {
      if(url.hostname!=="cdn.jsdelivr.net") departures.push(req.method()+" "+url.hostname+url.pathname);
      return r.abort();
    }
    if(url.search.includes("private-test") || url.search.includes("test-token"))errors.push("private query");
    if(url.pathname.startsWith("/api/") && !/^\/api\/(data\/|bus-stops)/.test(url.pathname))
      return r.fulfill({status:503,json:{error:"offline"}});
    return r.continue();
  });
  await page.addInitScript(home=>{
    if(home)localStorage.setItem("osan-home",JSON.stringify({name:"private-test",lat:37.138489,lon:127.085036}));
    Object.defineProperty(navigator,"clipboard",{value:{writeText:async url=>window.copied=url}});
    Object.defineProperty(navigator,"share",{value:undefined});
  },registered);
  return page;
};
async function fit(page,label) {
  const bad=await page.evaluate(()=>[document.documentElement,
    ...document.querySelectorAll(".topbar,.services-sheet,.services-menu,[data-kind],[data-facility],dialog[open]")]
    .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>[el.tagName,el.className,el.scrollWidth,el.clientWidth]));
  assert.deepEqual(bad,[],label);
}
const navigate=(page,path)=>page.goto(origin+"/"+path,{waitUntil:"domcontentloaded"});
async function share(page,kind) {
  const detail=page.locator("[data-facility]");
  await button(detail,"공유하기").or(detail.locator("button[aria-haspopup=dialog]")).first().click();
  const dialog=page.locator("dialog[open]");
  await dialog.locator("img").waitFor();
  await fit(page,kind+" share");
  await button(dialog,"링크 복사").click();
  await page.waitForFunction(k=>window.copied?.includes("?place="+k+"-"),kind);
  const url=await page.evaluate(()=>window.copied);
  assert.equal(new URL(url).origin,live);
  assert.match(new URL(url).search,new RegExp("^\\?place="+kind+"-[a-z0-9]{14}$"));
  await capture(page,kind+"-card");
  await page.goBack();
  await dialog.waitFor({state:"detached"});
  await detail.waitFor();
  return new URL(url).search;
}
try {
  const page=await open(390,844);
  await navigate(page,"");
  await page.locator(".visitor-services").click();
  const menu=page.locator("nav[aria-label='생활시설 지도']");
  await menu.waitFor();
  assert.equal(await menu.locator("button").count(),7);
  await capture(page,"menu");
  const links=[];
  for (const [kind,total,hint,filter] of cases) {
    await menu.locator("[data-entry=service-"+(kind==="grit"?"ice":kind)+"]").click();
    if(kind==="grit")await button(page.locator(".services-sheet"),"제설함").click();
    const list=page.locator("[data-kind="+kind+"]");
    await list.waitFor();
    assert.equal(new URL(page.url()).hash,"#services/"+kind);
    const rows=list.locator("li button[data-entry]");
    assert.equal(await rows.count(),total,kind);
    await fit(page,kind);
    await capture(page,kind+"-list");
    if(filter){
      await button(list,filter).click();
      const count=await rows.count();
      assert.ok(count>0 && count<total,kind+" filter");
      await button(list,"전체").click();
      const days=list.getByRole("group",{name:"방문일"});
      if(kind!=="inspection"){
        assert.equal(await days.locator("button").count(),7);
        assert.equal(await days.locator("button").first().getAttribute("aria-pressed"),"true");
        await days.locator("button").nth(1).click();
      }
    }
    if(kind==="charger"){
      await list.locator("summary").first().click();
      assert.match(await list.innerText(),/1666-0420/);
      await list.locator("summary").first().click();
    }
    const input=list.getByRole("searchbox");
    await input.fill("test-token");
    await list.getByText(/조건에 맞는 장소가/).waitFor();
    assert.equal(await rows.count(),0);
    await button(list,"조건 지우기").click();
    assert.equal(await rows.count(),total);
    if(kind==="kiosk")await input.fill("오산시청");
    const row=rows.first();
    await row.click();
    const panel=page.locator("[data-facility]");
    await panel.waitFor();
    assert.ok((await panel.innerText()).includes(hint),kind);
    if(kind==="kiosk") {
      const options=panel.getByRole("group",{name:"같은 건물의 설치 위치"});
      const first=await panel.getAttribute("data-facility");
      await options.locator("button").nth(1).click();
      assert.notEqual(await panel.getAttribute("data-facility"),first);
    }
    if(kind==="ice"){
      const options=panel.getByRole("group",{name:"도로 기점과 종점"});
      const count=await options.locator("button").count();
      assert.ok(count>=1);
      await options.locator("button").last().click();
      assert.equal(await options.locator("button").last().getAttribute("aria-pressed"),"true");
    }
    await fit(page,kind+" detail");
    const id=await panel.getAttribute("data-facility");
    await capture(page,kind+"-detail");
    const endpoint=kind==="ice" ? await panel.locator('[aria-pressed="true"]').innerText() : undefined;
    links.push({id,url:await share(page,kind),kind,endpoint});
    await page.locator(".services-sheet .sheet-back").click();
    await list.waitFor();
    if(kind==="kiosk") assert.equal(await input.inputValue(),"오산시청");
    await page.locator(".services-sheet .sheet-back").click();
    await menu.waitFor();
    console.log(kind,total,"list / filters / detail / share / return");
  }

  await page.close();
  // A fresh browser receives the same public record without its sender's filters.
  const recipient=await open(320,640);
  for (const {id,url,kind,endpoint} of links) {
    const response=await navigate(recipient,url);
    assert.equal(response.status(),200);
    await recipient.locator("[data-facility='"+id+"']").waitFor();
    await recipient.waitForFunction(url=>document.querySelector("meta[property='og:url']")?.content===url,live+"/"+url);
    if(endpoint)assert.equal(await recipient.locator('[data-facility] [aria-pressed="true"]').innerText(),endpoint);
    await fit(recipient,kind+" narrow");
    assert.equal(await recipient.evaluate(()=>localStorage.getItem("osan-home")),null);
    assert.equal(await recipient.locator("input[type=search]").count(),0);
    await recipient.locator(".services-sheet .sheet-back").click();
    await recipient.locator("[data-kind="+kind+"]").waitFor();
  }
  if(!safari) {
    // The two sub-metre records need distinct, tappable captions at 320 px.
    await navigate(recipient,"#services/grit");
    const list=recipient.locator("[data-kind=grit]");
    await list.getByRole("searchbox").fill("부산동 도로 옆 제설함");
    const bins=street.grit.filter(row=>row.address==="경기도 오산시 부산동 622").sort((a,b)=>a.lon-b.lon);
    assert.equal(bins.length,2);
    assert.equal(await list.locator("li button[data-entry]").count(),2);
    for(const [i,{id,name}] of bins.entries()) {
      assert.equal(await list.locator("li button[data-entry='"+id+"'] strong").innerText(),name+" · 등록 지점 "+"AB"[i]);
    }
    await button(list,"지도 보기").click();
    const pair=recipient.locator("button[data-service=grit][data-grit-pair]");
    await pair.nth(1).waitFor({timeout:30000});
    const [a,b]=await pair.evaluateAll(nodes=>nodes.map(node=>node.getBoundingClientRect().toJSON()));
    assert.ok(a.height>=44 && b.height>=44 && (a.right<=b.left || b.right<=a.left || a.bottom<=b.top || b.bottom<=a.top));
    await capture(recipient,"grit-pair-320");
    for (const [i,{id,name}] of bins.entries()) {
      const pin=recipient.locator("button[data-service=grit][data-selection='marker:"+id+"']");
      const title=name+" · 등록 지점 "+"AB"[i];
      assert.equal(await pin.getAttribute("aria-label"),title);
      await pin.tap();
      const detail=recipient.locator("[data-facility='"+id+"']");
      await detail.waitFor();
      assert.equal(await detail.locator("h2").innerText(),title);
      await recipient.locator("button.selected-place[data-selection='marker:"+id+"']").waitFor();
    }
  }
  await recipient.close();
  for (const [width,height] of [[390,844],[1280,800]]) {
    const desktop=width>820;
    const map=await open(width,height,desktop);
    await navigate(map,"#services/kiosk");
    const list=map.locator("[data-kind=kiosk]");
    await list.waitFor();
    if (desktop)assert.match(await list.innerText(),/우리집에서 가까운 순/);
    const find=list.getByRole("searchbox");
    await find.fill("근로자종합복지관");
    await button(list,"지도 보기").click();
    const pin=map.locator("button[data-service=kiosk]").filter({hasText:"근로자종합복지관"}).first();
    if (!safari) {
      await pin.waitFor({timeout:30000});
      await pin.click({trial:true});
      await capture(map,"pin-"+width);
      await pin.click();
    } else {
      // The Playwright WebKit host may not provide a GPU. The directory must still work.
      await button(list,"목록 보기").click();
      await list.locator("li button").first().click();
    }
    await map.locator("[data-facility]").waitFor();
    await fit(map,"map detail");
    await capture(map,"map-detail-"+width);
    await map.locator(".services-sheet .sheet-back").click();
    await list.waitFor();
    if(!safari)await button(list,"목록 보기").click();
    assert.equal(await find.inputValue(),"근로자종합복지관");
    await find.fill("");
    await button(list,"지도 보기").click();
    if(!safari) await map.waitForFunction(()=>document.querySelectorAll("button[data-service=kiosk]").length>0);
    await fit(map,"map");
    await capture(map,"map-"+width);
    await map.close();

    const streetMap=await open(width,height,desktop);
    await navigate(streetMap,"#services/yellow");
    const pads=streetMap.locator("[data-kind=yellow]");
    await pads.getByRole("searchbox").fill("매홀초");
    const results=pads.locator("li button");
    assert.equal(await results.count(),1);
    assert.match(await results.first().innerText(),/수청동 542/);
    await results.first().click();
    const chosen=streetMap.locator('[data-facility="yellow-9c5892e21263ca"]');
    await chosen.waitFor();
    assert.match(await chosen.innerText(),/청학로173번길·매홀로/);
    assert.match(await chosen.innerText(),/매홀초등학교에서 직선 237m/);
    if (!safari) await streetMap.locator('button[data-service=yellow].selected-place').first().waitFor({timeout:30000});
    await fit(streetMap,"school to street");
    await capture(streetMap,"street-"+width);
    await streetMap.close();
    console.log(width,"map and selection OK");
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual([...new Set(departures)],[]);
} finally {
  await browser.close();
}
