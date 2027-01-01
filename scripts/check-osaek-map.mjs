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
const btn = (name,scope=page)=>scope.getByRole("button",{name,exact:typeof name==="string"});
const tap = loc=>mobile ? loc.tap() : loc.click();
const map = page.getByRole("region",{name:"오색시장 골목 지도"});
const list = page.locator('[aria-label="선택한 구역 안내"]');
const shot = name=>out && page.screenshot({path:out+"/"+name+".png",animations:"disabled"});
const loaded = async () => {
  await page.getByRole("heading",{name:"다섯 골목 둘러보기"}).waitFor();
  await page.waitForFunction(()=>document.querySelector('[aria-label="오색시장 골목 지도"] svg')?.getBoundingClientRect().width>10);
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
  const sizes=[[320,568],[360,640],[375,667],[390,844],[412,915],[430,800],[768,1024],[844,390],[1280,820],[1024,768],
    [667,375],[896,414],[812,375],[640,360],[568,320],[384,640],[375,740],[360,780]];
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
      if([320,390,1280].includes(width)) await shot(width+(visit?"-visit":"-map"));
    }
  }
  console.log("no overlaps",sizes.length,"sizes");
  await page.setViewportSize({width:390,height:844});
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
  await tap(btn("녹색길",map));
  await btn("장보기",list).waitFor();
  await tap(btn("먹거리",list));
  const pick=btn(/춘가통닭/,list);
  await pick.evaluate(el=>el.scrollIntoView({block:"center"}));
  await wait();
  const y=await list.evaluate(el=>el.scrollTop);
  await tap(pick);
  await list.getByText("성호새싹길 31",{exact:true}).waitFor();
  await shot("selected-shop");
  const selected=list.locator("li[data-current=true]");
  assert.match(await selected.innerText(),/춘가통닭/);
  assert.ok(decodeURIComponent(page.url()).endsWith("성호새싹길-31/춘가통닭"));
  assert.match(await list.getByRole("link",{name:/길찾기/}).getAttribute("href"),/^https:\/\/map\.kakao\.com\/link\/to\/.*?,37\.15\d+,127\.07\d+$/);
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
  await list.getByText("빨강길",{exact:true}).waitFor();
  await tap(btn("전체 점포"));
  await btn("장보기",list).waitFor();
  assert.equal(await list.locator("[data-return-key]").count(),282);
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
