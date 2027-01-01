// node scripts/check-osaek-map.mjs http://localhost:3486 [--webkit] [--entry]
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, webkit } from "playwright-core";

const base = new URL(process.argv[2] || "http://localhost:3486");
assert.ok(["localhost","127.0.0.1"].includes(base.hostname)||base.origin==="https://osan-twin.vercel.app");
const mobile = process.argv.includes("--webkit");
const browser = mobile ? await webkit.launch() :
  await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const out = process.env.SHOT_DIR;
if (out) await mkdir(out,{ recursive:true });
const route = new URL("/market/osaek",base).href;
const entry = new URL("/#site-osaek-market",base).href;
const errors = [];
const page = await browser.newPage({
  viewport:{width:390,height:844},isMobile:mobile,hasTouch:mobile,serviceWorkers:"block",
  reducedMotion:"reduce",timezoneId:"Asia/Seoul",
});
page.setDefaultTimeout(11000);
page.on("pageerror",err=>errors.push(err.message.slice(0,140)));
const artwork = new Set();
page.on("request",req=>{
  const file=new URL(req.url()).pathname.match(/\/(guide|detail)\.[\w-]+\.webp$/);
  if (file) artwork.add(file[1]);
});
const btn = (name,scope=page)=>scope.getByRole("button",{name,exact:typeof name==="string"});
const tap = loc=>mobile ? loc.tap() : loc.click();
const map = page.getByRole("region",{name:"오색시장 골목 지도"});
const list = page.locator('[aria-label="선택한 구역 안내"]');
const shot = name=>out && page.screenshot({path:out+"/"+name+".png",animations:"disabled"});
// Count usable rows, not elements hidden by the map, sticky filters or sheet.
const visibleShops = () => list.evaluate(el=>{
  const view=el.getBoundingClientRect();
  const top=el.querySelector('[aria-label="품목 선택"]').getBoundingClientRect().bottom;
  return [...el.querySelectorAll("[data-return-key]")].filter(row=>{
    const rect=row.getBoundingClientRect();
    return rect.height>=44 && rect.top>=top-.5 && rect.bottom<=view.bottom+.5 &&
      row.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2));
  }).length;
});
const loaded = async () => {
  await page.getByRole("heading",{name:"다섯 골목 둘러보기"}).waitFor();
  await page.waitForFunction(()=>document.querySelector('[aria-label="오색시장 골목 지도"] svg')?.getBoundingClientRect().width>10);
};
const checkArt = async (name,width,height)=>{
  const image=map.locator(`img[src*="/${name}."]`);
  await image.evaluate(async el=>{ await el.decode(); });
  const dimensions=await image.evaluate(el=>[el.naturalWidth,el.naturalHeight]);
  assert.deepEqual(dimensions,[width,height],name);
  // The map becomes visible again after picking a shop. Measure both
  // layers together after the ResizeObserver updates the camera.
  await wait();
  const [plan,art]=await image.evaluate(el=>[
    el.parentElement.querySelector("svg").getBoundingClientRect().toJSON(),
    el.getBoundingClientRect().toJSON(),
  ]);
  assert.ok(Math.abs((art.x+art.width/2)-(plan.x+plan.width/2))<1,"east-west alignment");
  assert.ok(Math.abs((art.y+art.height/2)-(plan.y+plan.height/2))<1,"north-south alignment");
};
const open = async url=>{
  await page.goto(url,{waitUntil:"domcontentloaded"});
  await page.waitForLoadState("load",{timeout:7000}).catch(()=>{});
};
const wait = () => page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
try {
  if(process.argv.includes("--entry")){
    await open(entry);
    const panel=page.locator(".site-panel");
    const link=panel.getByRole("link",{name:/시장 안 지도/});
    await link.waitFor({timeout:25000});
    assert.equal(artwork.size,0,"the city view should not fetch the indoor map");
    await shot("entry");
    assert.equal(await link.getAttribute("href"),"/market/osaek");
    assert.ok(await panel.locator(".market-days").count());
    await tap(link);
    await loaded();
    await page.goBack();
    await link.waitFor();
    await tap(link);
  } else await open(route);
  await loaded();
  await checkArt("guide",1600,1440);
  assert.deepEqual([...artwork],["guide"],"no detail download at the overview");
  const sizes=[[320,568],[360,640],[375,667],[390,844],[412,915],[430,800],[768,1024],[844,390],[1280,820],[1024,768],
    [667,375],[896,414],[812,375],[640,360],[568,320],[384,640],[375,740],[360,780],
    [280,653],[1024,1366],[1920,460],[854,1280],[390,926],[800,600],[1366,768]];
  for (const [width,height] of sizes){
    await page.setViewportSize({width,height});
    for (const visit of [false,true]){
      const target=btn(visit?"주차·편의시설":"골목별");
      await tap(target);
      await page.locator('[aria-pressed="true"]').filter({hasText:visit?"주차·편의시설":"골목별"}).first().waitFor();
      await wait();
      const state=await map.evaluate(element=>{
        const nodes=[...element.querySelectorAll("button")];
        const overlap=nodes.filter((e,i)=>{
          const a=e.getBoundingClientRect();
          return nodes.slice(0,i).some(other=>{
            const b=other.getBoundingClientRect();
            return a.right>b.left && a.left<b.right && a.bottom>b.top && a.top<b.bottom;
          });
        });
        return {overlap:overlap.map(b=>b.innerText), buttons:nodes.length, width:document.documentElement.scrollWidth};
      });
      assert.deepEqual(state,{overlap:[],buttons:visit?13:11,width},width+"×"+height+" visit="+visit);
      if(width===320 || (width===390 && height===844) || width===1280) await shot(width+(visit?"-visit":"-map"));
    }
  }
  console.log("no overlaps",sizes.length,"sizes");
  for (const [width,height] of [[320,568],[568,320]]) {
    await page.setViewportSize({width,height});
    await wait();
    for (const [hash,name] of [["오산로-272",/오산로 272 위치로/],["오산로290번길-4",/맘스거리 4 · 오산로290번길 4/],
      ["bus-south",/24119/],["bus-north",/24179/]]) {
      await page.evaluate(key=>{location.hash=encodeURIComponent(key);},hash);
      const selected=btn(name,map);
      await map.locator('img[src*="/detail."]').waitFor();
      await selected.waitFor();
      await wait();
      assert.ok(await selected.evaluate(el=>{
        const b=el.getBoundingClientRect();
        return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));
      }),hash+" must remain selectable");
      assert.equal(await btn("선택 위치로",map).count(),0,"the marker is already in view");
    }
  }
  await page.setViewportSize({width:390,height:844});
  await tap(btn("주차·편의시설"));
  await btn(/제2공영주차장/,list).waitFor();
  await tap(btn(/제2공영주차장/,map));
  await list.getByText(/24시간 운영/).waitFor();
  assert.match(await list.innerText(),/화장실 24시간/);
  await tap(btn(/‹ 주차·편의시설/));
  await tap(btn(/고객지원센터/,list));
  await list.getByText(/오색뜰화장실/).waitFor();
  assert.equal(await list.locator("a[href^='tel:']").getAttribute("href"),"tel:031-376-4141");
  await tap(btn("골목별"));
  await loaded();
  await tap(btn(/제1공영주차장/,map));
  await list.getByText(/처음 90분/).waitFor();
  await tap(btn(/‹ 골목 목록/));
  await loaded();
  // Hit the street under the arcade, not an HTML sign.
  const frame=await map.locator("svg").first().boundingBox();
  const x=frame.x+frame.width*177/400, streetY=frame.y+frame.height*157/480;
  if (mobile) await page.touchscreen.tap(x,streetY);
  else await page.mouse.click(x,streetY);
  await page.getByRole("heading",{name:"아름거리",exact:true}).waitFor();
  assert.equal(new URL(page.url()).hash,"#areum");
  await tap(btn("지도 보기"));
  await btn("가게 목록").waitFor();
  await map.waitFor();
  await wait();
  await shot("arcade");
  await tap(btn("가게 목록"));
  await tap(btn(/‹ 골목 목록/));
  await loaded();
  await tap(btn("녹색길",map));
  await btn("장보기",list).waitFor();
  await tap(btn("먹거리",list));
  const pick=btn(/춘가통닭/,list);
  await pick.evaluate(el=>el.scrollIntoView({block:"center"}));
  await wait();
  const y=await list.evaluate(el=>el.scrollTop);
  await tap(pick);
  await list.getByText("성호새싹길 31",{exact:true}).waitFor();
  await checkArt("detail",3024,3584);
  await btn("녹색길 31 · 성호새싹길 31 위치로 다시 맞추기",map).waitFor();
  await shot("selected-shop");
  const selected=list.getByRole("heading",{name:"춘가통닭",exact:true});
  await btn("‹ 녹색길 목록").waitFor();
  assert.equal(await list.getByText("춘가통닭",{exact:true}).count(),1);
  assert.equal(await list.locator("li").count(),9);
  assert.match(await selected.innerText(),/춘가통닭/);
  assert.ok(decodeURIComponent(page.url()).endsWith("성호새싹길-31/춘가통닭"));
  assert.match(await list.getByRole("link",{name:/길찾기/}).getAttribute("href"),/^https:\/\/map\.kakao\.com\/link\/to\/.*?,37\.15\d+,127\.07\d+$/);
  // Tapping a neighbour must change both the heading and the directions.
  const neighbour = list.locator("li button").first();
  const name = await neighbour.locator("strong").innerText();
  const firstLink = await list.getByRole("link",{name:/길찾기/}).getAttribute("href");
  await tap(neighbour.locator("strong"));
  await list.getByRole("heading",{name,exact:true}).waitFor();
  assert.ok(decodeURIComponent(page.url()).endsWith("성호새싹길-31/"+name));
  assert.notEqual(await list.getByRole("link",{name:/길찾기/}).getAttribute("href"),firstLink);
  await tap(btn(/춘가통닭/,list));
  await selected.waitFor();
  await page.goBack();
  await pick.waitFor();
  await wait();
  assert.equal(await btn("먹거리",list).getAttribute("aria-pressed"),"true");
  assert.ok(Math.abs(y-await list.evaluate(el=>el.scrollTop))<3,"return scroll");
  if (!mobile) assert.ok(await pick.evaluate(el=>document.activeElement===el),"return focus");
  await page.goForward();
  await selected.waitFor();
  assert.match(await selected.innerText(),/춘가통닭/);
  await page.reload();
  await selected.waitFor();
  assert.match(await selected.innerText(),/춘가통닭/);
  await tap(btn("지도 전체 보기"));
  await tap(btn("빨강길",map));
  await page.getByRole("heading",{name:"빨강길",exact:true}).waitFor();
  for (const [width,height,min] of [[320,480,3],[320,568,4],[568,320,2],[844,390,3],[1280,820,5],[393,690,6]]) {
    await page.setViewportSize({width,height});
    await wait();
    assert.equal(await list.locator("[data-return-key]").count(),88);
    const shown=await visibleShops();
    assert.ok(shown>=min,`${width}×${height}: only ${shown} complete shops`);
    assert.equal(await map.isVisible(),width>519,"keep the landscape map visible");
    if(width===393 || width===844) await shot(width+"-shops");
  }
  await list.evaluate(el=>el.scrollTop=523);
  const scroll=await list.evaluate(el=>el.scrollTop);
  assert.ok(scroll>400);
  await tap(btn("지도 보기"));
  await btn("빨강길",map).waitFor();
  await wait();
  await shot("alley-map");
  await tap(btn("가게 목록"));
  await wait();
  assert.ok(Math.abs(scroll-await list.evaluate(el=>el.scrollTop))<3,"keep the reading position");
  await tap(btn("지도 보기"));
  await tap(btn("지도 확대"));
  await tap(btn(/점포 [0-9]+곳/,map).first());
  const addressList = list.getByText(/건물 위치 기준/);
  await addressList.waitFor();
  const row = list.locator("li button").first();
  const shop = await row.locator("strong").innerText();
  await tap(row);
  await list.getByRole("heading",{name:shop,exact:true}).waitFor();
  await tap(btn(/점포 목록/));
  await addressList.waitFor();
  await tap(btn("‹ 빨강길 목록"));
  await btn("생활",list).waitFor();
  await wait();
  assert.ok(Math.abs(scroll-await list.evaluate(el=>el.scrollTop))<3,"restore the list behind the map");
  await tap(btn("먹거리",list));
  await wait();
  assert.equal(await list.evaluate(el=>el.scrollTop),0,"start from the first match on filter change");
  assert.ok(await visibleShops()>=5);
  await tap(btn("전체 점포"));
  await btn("장보기",list).waitFor();
  assert.equal(await list.locator("[data-return-key]").count(),282);
  assert.ok(await visibleShops()>=5);
  await shot("all-shops");
  await list.evaluate(el=>el.scrollTop=3100);
  await tap(btn("장보기",list));
  await tap(btn(/서산방앗간/,list));
  await list.getByText("오산로272번길 8",{exact:true}).waitFor();
  await tap(btn(/‹ 전체 점포/));
  await btn(/서산방앗간/,list).waitFor();
  assert.equal(await btn("장보기",list).getAttribute("aria-pressed"),"true");
  await tap(btn("골목별"));
  await loaded();
  await tap(btn("지도 크게 보기"));
  await btn("목록 크게 보기").waitFor();
  await tap(btn("지도 확대"));
  await map.getByRole("button",{name:/점포 [0-9]+곳/}).first().waitFor();
  await shot("numbers");
  if (!mobile) {
    const box = await map.boundingBox();
    const old = page.url();
    await page.mouse.move(box.x+120,box.y+138);
    await page.mouse.down();
    await page.mouse.move(box.x+189,box.y+232,{steps:12});
    await page.mouse.up();
    assert.equal(page.url(),old,"dragging must not open a sign");
  }
  await tap(map.getByRole("button",{name:/점포 [0-9]+곳/}).first());
  await list.getByText(/건물 위치 기준/).waitFor();
  await btn("지도 크게 보기").waitFor();
  if(process.argv.includes("--entry")) {
    await tap(page.getByRole("link",{name:/오색시장 상세로 돌아가기/}));
    await page.locator(".market-days").waitFor({timeout:20000});
  }
  assert.deepEqual(errors,[]);
  console.log("OK",mobile?"WebKit touch":"Chromium",base.origin);
} catch (error) {
  await shot("failed");
  console.error(decodeURIComponent(page.url()),(await list.innerText({timeout:1000}).catch(()=>"")).slice(0,130),errors);
  throw error;
} finally {
  await browser.close();
}
