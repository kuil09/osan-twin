// node scripts/check-city-markers.mjs http://localhost:3362
import assert from "node:assert/strict";
import { chromium } from "playwright-core";

const base=process.argv[2] ?? "http://localhost:3000";
const browser=await chromium.launch({channel:"chrome"});
try {
  for (const width of [390,1280]) {
    const page=await browser.newPage({viewport:{width,height:width===390?844:800}});
    const errors=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(10_000);
    const shop=page.locator(".home-clay-marker.shop");
    const civic=page.locator("button.map-life.community_center");
    const panel=page.locator(".map-detail");
    const toggle=page.locator(".map-layer-toggle");
    const layers=async open=>{
      if (await page.locator(".map-wrap.tools-open").count()===Number(open)) return;
      if (await toggle.isVisible()) await toggle.click();
      else await page.locator(".map-tools button").first().click();
      await page.waitForFunction(open=>document.querySelector(".map-wrap")?.classList.contains("tools-open")===open,open);
    };
    const clickLayer=async label=>{
      await layers(true);
      await page.locator(".map-tools label").filter({hasText:label}).click();
      await layers(false);
    };
    const inspect=async (item,keyboard=false)=>{
      const label=await item.innerText();
      if(keyboard) await item.press("Enter");
      else await item.click();
      await panel.waitFor();
      assert.equal(await panel.locator("h2").innerText(),label);
      const official=await panel.getByRole("link",{name:/공식 원문/}).getAttribute("href");
      assert.ok(new URL(official).hostname.endsWith(".go.kr"));
      await panel.getByRole("button",{name:"닫기"}).click();
      return label;
    };
    const ready=page.waitForResponse(response=>new URL(response.url()).pathname==="/api/life" && response.ok());
    await page.goto(base+"/map",{waitUntil:"domcontentloaded"});
    await ready;
    await page.locator(".map-labels button").first().waitFor();
    await civic.first().waitFor();
    await page.waitForTimeout(450);
    const checkOffice=async()=>{
      const result=await civic.first().evaluate(el=>{
        const r=el.getBoundingClientRect();
        const hit=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
        const overlaps=[...document.querySelectorAll(".map-labels button,.map-labels .map-label,.map-labels .map-sign")].filter(other=>{
          const b=other.getBoundingClientRect();
          return other!==el && Math.min(r.right,b.right)>Math.max(r.left,b.left) && Math.min(r.bottom,b.bottom)>Math.max(r.top,b.top);
        }).map(other=>other.innerText);
        return {overlaps,tappable:el.contains(hit),clipped:el.firstChild.scrollWidth>el.firstChild.clientWidth};
      });
      assert.deepEqual(result,{overlaps:[],tappable:true,clipped:false});
    };
    await checkOffice();
    const center=await inspect(civic.first(),true);
    await layers(false);
    assert.equal(await shop.count(),0);
    assert.equal(await page.locator(".home-clay-marker.life").count(),0);
    console.log(width,"default city office labels",await civic.count(),"event labels",await page.locator(".home-clay-marker.event").count());
    await clickLayer("학교·주민센터");
    await civic.first().waitFor({state:"detached"});
    assert.equal(await page.locator(".map-labels button").filter({hasText:/^(중앙동|대원1동) 행정복지센터$/}).count(),0);
    await clickLayer("학교·주민센터");
    await civic.first().waitFor();
    await checkOffice();
    await inspect(civic.first());
    await clickLayer("학교·주민센터");
    await clickLayer("생활 상가");
    if(width===390){
      // In portrait the market block starts outside the viewport.
      await page.mouse.move(328,554);
      await page.mouse.down();
      await page.mouse.move(135,330,{steps:7});
      await page.mouse.up();
      await page.waitForTimeout(600);
    }
    await shop.first().waitFor();
    const store=await inspect(shop.first());
    await clickLayer("생활 상가");
    await shop.first().waitFor({state:"detached"});
    assert.equal(await page.evaluate(()=>document.body.scrollWidth>innerWidth),false);
    assert.deepEqual(errors,[]);
    console.log(width,store,center,"(original calendar)","layer visibility, names and official links OK");
    await page.close();
  }
} finally {
  await browser.close();
}
