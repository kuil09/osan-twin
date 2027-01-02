// node scripts/check-osaek-stores.mjs http://localhost:3000 [--webkit]
import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { chromium, webkit } from "playwright-core";

const base = new URL(process.argv[2] || "http://localhost:3000");
const archive=JSON.parse(readFileSync(new URL("../src/lib/live/osaek-reviewed.json",import.meta.url),"utf8"));
const shots=process.env.SHOT_DIR;
if (shots) mkdirSync(shots,{recursive:true});
const errors=[];
const browser = process.argv.includes("--webkit") ? await webkit.launch() :
  await chromium.launch({channel:"chrome", args:["--enable-unsafe-swiftshader"]});
async function setup(width,height,home=false) {
  const page=await browser.newPage({viewport:{width,height},hasTouch:width<500,locale:"ko-KR",
    timezoneId:"Asia/Seoul",reducedMotion:"reduce",serviceWorkers:"block"});
  page.setDefaultTimeout(25_000);
  const requests=[];
  page.on("pageerror",e=>errors.push(e.message.split("\n")[0].slice(0,100)));
  page.on("request",req=>{
    const u=new URL(req.url());
    if (u.pathname==="/api/osaek-pay" && u.search!=="?view=badges") requests.push(req);
    if (u.pathname.includes("RegionMnyFacltStus") || u.pathname.includes("osaek-reviewed.json") ||
      u.pathname.startsWith("/money/") || /해독|대원1동|원당로|test-private/i.test(decodeURIComponent(u.search)))
      errors.push("외부 조회 또는 검색어 노출");
  });
  await page.route("**/*",route=>{
    const u=new URL(route.request().url());
    if (u.origin!==base.origin) return route.abort();
    if (/^\/api\/(arrivals|buses|live|traffic|its|water|feeds)(\/|$)/.test(u.pathname))
      return route.fulfill({status:503,body:"{}"});
    return route.continue();
  });
  if (home) await page.addInitScript(()=>localStorage.setItem("osan-home",JSON.stringify({
    name:"공개 위치",lat:37.134397,lon:127.072197,dong:"대원1동",address:"경기대로 107",
  })));
  const shot=async name=>{
    await page.waitForTimeout(220);
    const overflow=await page.locator(".register-actions,.pay-sheet,.merchant-sheet,.pay-sheet button,.merchant-sheet button").evaluateAll(nodes=>
      nodes.filter(n=>n.clientWidth && n.scrollWidth>n.clientWidth+2).map(n=>n.tagName));
    assert.deepEqual(overflow,[],name+" · 가로 넘침");
    if (shots) await page.screenshot({path:shots+"/"+width+"-"+name+".png"});
  };
  const list=page.locator(".pay-sheet");
  const query=page.getByRole("searchbox",{name:"가게 이름, 업종, 도로명"});
  const rows=list.locator("button[data-entry]");
  const detail=page.locator(".merchant-sheet");
  const back=async()=>{
    await detail.locator(".sheet-back").click();
    await rows.first().waitFor();
    assert.equal(new URL(page.url()).hash,"#osaek-pay");
  };
  return {page,requests,list,query,rows,detail,shot,back};
}

try {
  {
    const {page,requests,list,query,rows,detail,shot,back}=await setup(390,806,true);
    const initial=[];
    const collect=response=>{
      if (response.status()===200 && response.request().resourceType()==="script" &&
        response.url().startsWith(base.origin+"/_next/")) initial.push(response);
    };
    page.on("response",collect);
    await page.goto(base.href,{waitUntil:"domcontentloaded"});
    await page.getByRole("button",{name:/생활편의/}).first().click();
    const entry=page.getByRole("button",{name:/^오색전 가맹점/});
    await entry.waitFor();
    assert.equal(requests.length,0,"기본 지도·생활편의는 전체 명부를 받지 않는다");
    page.off("response",collect);
    assert.ok(initial.length>2);
    // Loading the map may include a handful of the same places. It should
    // never load a whole merchant index or the directory controls.
    const {merchants}=JSON.parse(readFileSync(new URL("../src/lib/osaek-pay-data.json",import.meta.url),"utf8"));
    const badges=merchants.filter(r=>r.name.length>7).slice(0,48);
    const directory=archive.items.filter(r=>r.name.length>7).slice(-48);
    for(const response of initial) {
      const js=await response.text();
      for (const sample of [badges,directory])
        assert.ok(sample.filter(r=>js.includes(r.name)).length<sample.length/2,"첫 화면에 명부 포함");
      assert.ok(!js.includes("가게 이름, 업종, 도로명"),"첫 화면에 사용처 목록 포함");
    }
    await shot("life");
    await entry.click();
    await rows.first().waitFor();
    assert.equal(await rows.count(),24);
    assert.equal(new URL(page.url()).hash,"#osaek-pay");
    assert.match(await list.innerText(),/집에서 가까운 순/);
    const near=list.getByRole("button",{name:"우리집 반경 1km"});
    const area=list.getByLabel("동네 선택"),category=list.getByLabel("업종 선택");
    assert.ok(await area.evaluate(el=>el.clientHeight>=42));
    assert.equal(await area.locator('optgroup[label="행정동"] option').count(),8);
    await shot("list");
    await near.click();
    await area.selectOption("대원1동");
    await category.selectOption({label:"병원·약국"});
    await query.fill("해독 한의원");
    assert.equal(await rows.count(),1);
    await shot("query");
    await query.press("Enter");
    await rows.first().click();
    await detail.getByRole("heading",{name:"해독한의원",exact:true}).waitFor();
    assert.match(await detail.innerText(),/경기대로 107/);
    assert.match(await detail.innerText(),/집에서 직선/);
    const official=new URL(await detail.getByRole("link",{name:/시청에서/}).getAttribute("href"));
    assert.equal(official.origin+official.pathname,"https://www.osan.go.kr/money/front/member/search.do");
    assert.equal(official.searchParams.get("keyword"),"해독한의원");
    const map=await detail.getByRole("link",{name:/길찾기/}).getAttribute("href");
    assert.match(map,/^https:\/\/map\.kakao\.com\/link\/to\//);
    assert.ok(!map.includes("37.134397"));
    const active=page.locator(".pay-label.selected-place");
    await active.waitFor();
    assert.equal(await active.innerText(),"해독한의원");
    assert.equal(await page.locator(".pay-label").count(),1);
    assert.ok((await active.boundingBox()).y < (await detail.boundingBox()).y);
    await shot("focused");
    const clinic=detail.getByRole("button",{name:/진료시간/});
    await clinic.click();
    await page.locator(".detail-sheet:not(.merchant-sheet)").getByRole("heading",{name:"해독한의원",exact:true}).waitFor();
    await page.locator(".sheet-back").click();
    await detail.waitFor();
    await back();
    assert.equal(await query.inputValue(),"해독 한의원");
    assert.equal(await area.inputValue(),"대원1동");
    assert.equal(await category.inputValue(),"병원·약국");
    assert.equal(await near.getAttribute("aria-pressed"),"true");
    await query.fill("test-private");
    assert.equal(await rows.count(),0);
    assert.match(await list.innerText(),/조건에 맞는 가맹점이 없어요/);
    await list.getByRole("button",{name:"초기화"}).click();
    await list.getByRole("button",{name:"24곳 더 보기"}).click();
    assert.equal(await rows.count(),48);
    const row=rows.nth(32);
    await row.evaluate(el=>el.scrollIntoView({block:"center"}));
    const scrollTop=await list.evaluate(el=>el.scrollTop);
    assert.ok(scrollTop>400);
    await row.press("Enter");
    await detail.waitFor();
    await page.goBack();
    await rows.nth(32).waitFor();
    assert.equal(await rows.count(),48);
    assert.equal(await row.evaluate(el=>el===document.activeElement),true);
    assert.ok(Math.abs(await list.evaluate(el=>el.scrollTop)-scrollTop)<=2);
    assert.equal(requests.length,1);
    assert.equal(requests[0].url(),base.origin+"/api/osaek-pay");
    assert.equal(requests[0].method(),"GET");
    await list.locator(".sheet-back").click();
    await entry.waitFor();
    assert.equal(await page.locator(".pay-label").count(),0);
    await page.close();
    console.log("우리집 거리·가맹점 검색·기존 장소·목록 복원·요청 격리 OK");
  }
  {
    const {page,requests,query,list,rows,detail,shot,back}=await setup(1280,790);
    await page.goto(base.href+"#osaek-pay",{waitUntil:"domcontentloaded"});
    await rows.first().waitFor();
    assert.equal(await list.getByRole("button",{name:"우리집 반경 1km"}).count(),0);
    assert.match(await list.innerText(),/가나다순/);
    await query.fill("오산로 23");
    assert.ok(await rows.count()>0);
    for (const row of await rows.all()) assert.equal(await row.locator("span span").last().innerText(),"오산로 23");
    // Open a map feature alongside the desktop list before ever choosing
    // a merchant. Back must recover the draft query too.
    await page.waitForFunction(()=>[...document.querySelectorAll(".map-labels button.stop,.map-labels button.life")].some(el=>{
      const r=el.getBoundingClientRect();
      return r.width && document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest("button")===el;
    }));
    await page.evaluate(()=>[...document.querySelectorAll(".map-labels button.stop,.map-labels button.life")].find(el=>{
      const r=el.getBoundingClientRect();
      return r.width && document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest("button")===el;
    }).click());
    await page.locator(".detail-sheet:not(.pay-sheet) .sheet-back").click();
    await rows.first().waitFor();
    assert.equal(await query.inputValue(),"오산로 23");
    await query.fill("남부대로 330-17");
    await rows.filter({hasText:"더블유짐"}).first().click();
    await detail.getByRole("heading",{name:/같은 주소/}).waitFor();
    const names=page.locator(".map-labels .pay-label");
    const active=names.and(page.locator("[aria-current=true]"));
    await active.waitFor();
    await detail.locator("button[data-entry]").filter({hasText:"창민송탄연탄불생고기"}).first().click();
    await detail.getByRole("heading",{name:/창민송탄연탄불생고기/}).waitFor();
    await page.locator(".pay-label.selected-place").filter({hasText:"남부대로 330-17"}).waitFor();
    assert.equal(await names.count(),1);
    await shot("food");
    await back();
    assert.equal(await query.inputValue(),"남부대로 330-17");
    await query.fill("원당로 35");
    await rows.filter({hasText:"가마치통닭오산원동롯데캐슬점"}).first().click();
    await detail.getByText(/단지 대표 위치/).waitFor();
    await shot("complex");
    await back();
    await query.fill("돌담푸드");
    await rows.filter({hasText:"주소만"}).first().click();
    await detail.waitFor();
    assert.equal(await detail.getByRole("link",{name:/길찾기/}).count(),0);
    assert.equal(await names.count(),0);
    await detail.getByText(/주소로만 안내/).waitFor();
    await shot("no-map");
    await back();
    await list.getByRole("button",{name:"초기화"}).click();
    await list.getByLabel("동네 선택").selectOption("legal:원동");
    await list.getByLabel("업종 선택").selectOption({label:"마트·편의점"});
    await shot("filter");
    await rows.first().click();
    await active.waitFor();
    const other=page.locator(".pay-label:not([aria-current])").first();
    await other.waitFor();
    assert.ok(await names.count()<=9);
    await shot("neighbours");
    const selected=await other.innerText();
    await other.click();
    await detail.getByRole("heading",{name:selected,exact:true}).waitFor();
    // Map labels are projected on the next Three.js frame after the React panel commits.
    await active.filter({hasText:selected}).waitFor({timeout:2500});
    assert.equal(await active.innerText(),selected);
    await back();
    assert.equal(await list.getByLabel("동네 선택").inputValue(),"legal:원동");
    await list.locator(".sheet-close").click();
    await page.locator(".pay-open").waitFor();
    assert.equal(requests.length,1);
    await page.close();
    console.log("직접 링크·건물별 가맹점·식당·단지·주소만·주변 텍스트 선택 OK");
  }
  {
    const {page,query,requests,list,rows,shot}=await setup(320,590);
    let retry=false;
    const yesterday=new Intl.DateTimeFormat("sv-SE",{timeZone:"Asia/Seoul"}).format(Date.now()-86_400_000);
    await page.route("**/api/osaek-pay",async route=>{
      if (retry) return route.fulfill({json:{...archive,asOf:yesterday,stale:true}});
      await new Promise(resolve=>setTimeout(resolve,850));
      return route.fulfill({status:503,json:{}});
    });
    await page.goto(base.href,{waitUntil:"domcontentloaded"});
    const start=page.locator(".pay-open");
    await start.waitFor();
    await shot("guest");
    await start.click();
    await list.getByText(/오산시 가맹점을 불러오고/).waitFor();
    await list.getByRole("alert").waitFor();
    await shot("offline");
    retry=true;
    await list.getByRole("button",{name:"다시 시도"}).click();
    await rows.first().waitFor();
    assert.equal(await list.locator("time").getAttribute("datetime"),yesterday);
    await list.getByText(/이전 조회 결과/).waitFor();
    await shot("previous");
    await query.fill("cu");
    assert.ok(await rows.count()>0);
    await query.press("Escape");
    assert.equal(await query.inputValue(),"");
    await list.locator(".sheet-close").click();
    await start.waitFor();
    assert.equal(requests.length,2);
    await page.close();
    console.log("320px·집 등록 전·조회 실패와 재시도·이전 조회일 표기 OK");
  }
  {
    const {page,requests,rows,detail,back}=await setup(390,806,true);
    const before=Date.parse("2027-01-02T23:59:00+09:00");
    await page.clock.install({time:new Date(before)});
    const shop={name:"명부테스트",industry:"가구판매점",address:"시장길 3",legal:"오산동",
      point:{lat:37.149265,lon:127.068918,dong:"중앙동"}};
    let round=0;
    await page.route("**/api/osaek-pay",route=>{
      round++;
      const asOf=round===1?"2027-01-02":"2027-01-03";
      const items=[round<3?shop:{...shop,name:"새가맹점"}];
      const validUntil=before+[0,60_000,180_000,600_000][Math.min(3,round)];
      return route.fulfill({json:{asOf,items,registrations:1,validUntil,stale:false}});
    });
    await page.goto(base.href+"#osaek-pay",{waitUntil:"domcontentloaded"});
    await rows.filter({hasText:shop.name}).first().click();
    await detail.locator('time[datetime="2027-01-02"]').waitFor();
    const label=page.locator(".map-labels .pay-label").filter({hasText:shop.name});
    await label.waitFor();
    await page.clock.fastForward(120_000);
    await detail.locator('time[datetime="2027-01-03"]').waitFor();
    await label.waitFor();
    await page.clock.fastForward(120_000);
    await detail.getByText(/현재 명부에 같은 상호와 주소가 없어요/).waitFor();
    await label.waitFor({state:"detached"});
    assert.equal(await detail.locator("[data-directions],time").count(),0);
    await back();
    assert.match(await rows.first().innerText(),/새가맹점/);
    assert.equal(requests.length,3);
    await page.close();
    console.log("자정 명부 교체·가맹점 재연결·빠진 매장 표시 해제·한 번에 목록 복귀 OK");
  }
  assert.deepEqual(errors,[]);
} finally {await browser.close()}
