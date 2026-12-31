// node scripts/check-flood-ui.mjs 3400 /tmp
import assert from "node:assert/strict";
import {chromium} from "playwright-core";
import {join} from "node:path";
const arg=process.argv[2]??"3000", out=process.argv[3];
const base=/^\d+$/.test(arg)?"http://localhost:"+arg:new URL(arg).origin;
const port=new URL(base).port || "prod";
const browser=await chromium.launch({channel:"chrome"});
try{
  for(const width of [390,1280,320]){
    const touch=width<860;
    const p=await browser.newPage({viewport:{width,height:width===390?844:touch?568:800},isMobile:touch,hasTouch:touch,reducedMotion:"reduce"});
    const errors=[];
    p.setDefaultTimeout(10000);
    p.on("pageerror",e=>errors.push(e.message));
    let requests=0;
    await p.route("**/api/**",r=>{
      const path=new URL(r.request().url()).pathname;
      if(path.endsWith("/scenario_flood.json")){
        requests++;
        if(width===320 && requests===1) return r.fulfill({status:503,body:"{}"});
      }
      if(path.startsWith("/api/data/")) return r.continue();
      if(path==="/api/traffic") return r.fulfill({json:{roads:[{road:"경기대로",speed:30}],stale:false,unavailable:false,fetchedAt:new Date().toISOString()}});
      if(path==="/api/buses") return r.fulfill({json:{buses:[],routes:[],mode:"live",collected_at:new Date().toISOString()}});
      return r.fulfill({status:503,body:"{}"});
    });
    const shot=async name=>{if(out)await p.screenshot({path:join(out,"flood-"+port+"-"+width+"-"+name+".png")});};
    const click=el=>touch?el.tap():el.click();
    await p.goto(base+"/map",{waitUntil:"domcontentloaded"});
    await p.waitForSelector("canvas.map-canvas");
    await p.locator(".map-feed.with-roads").waitFor();
    await p.locator(".map-status").first().waitFor({state:"hidden"});
    const toggle=p.locator(touch?".map-layer-toggle":".map-tools button").first();
    const check=name=>p.getByRole("checkbox",{name,exact:true});
    const flood=check("침수 취약 지형 추정");
    assert.equal(requests,0);
    if(touch)await click(toggle);
    const river=p.locator(".map-river");
    await click(river.locator("summary"));
    const waterLinks=async region=>{
      await region.locator('a[href$="/sumun/waterlevelList.do"]').waitFor();
      await region.locator('a[href$="/flood/fldfctCurrentList.do"]').waitFor();
      assert.match(await region.innerText(),/탑동대교/);
    };
    await waterLinks(river);
    await click(river.locator("summary"));
    await click(flood);
    await click(toggle);
    const key=p.locator(".flood-key:enabled"), dialog=p.getByRole("dialog");
    if(width===320){
      const failure=p.locator(".map-detail").filter({hasText:"침수 취약 지형 추정 자료를 열 수 없어요"});
      await failure.waitFor();
      assert.doesNotMatch(await failure.innerText(),/\.json|Error/);
      assert.equal(await p.locator(".flood-key").count(),0);
      await click(failure.getByRole("button",{name:"다시 시도"}));
      await failure.waitFor({state:"detached"});
    }
    await key.waitFor();
    await p.waitForTimeout(350);
    await shot("legend");
    const collisions=await key.evaluate(el=>{
      const a=el.getBoundingClientRect();
      return [...document.querySelectorAll(".map-labels button,.map-tools,.map-feed,.map-route-select,.map-zoom,.map-reset,.map-village-toggle,.map-credit")]
        .filter(o=>{
          const b=o.getBoundingClientRect();
          return Math.min(a.right,b.right)>Math.max(a.left,b.left)&&Math.min(a.bottom,b.bottom)>Math.max(a.top,b.top);
        }).map(o=>o.className);
    });
    assert.deepEqual(collisions,[]);
    assert.match(await key.ariaSnapshot(),/실황 아님/);
    await click(key);
    await dialog.waitFor();
    await waterLinks(dialog);
    const text=await dialog.innerText();
    for(const word of ["실제 침수","예보","공식 위험구역","안전","한국시간","Copernicus","OpenStreetMap","상대고도","일부"]) assert.ok(text.includes(word),word);
    await shot("dialog");
    await click(dialog.locator("summary"));
    assert.equal(await dialog.locator("tbody tr").count(),8);
    await p.keyboard.press("Escape");
    await dialog.waitFor({state:"hidden"});
    await click(toggle);
    for(const name of ["건물","버스","학교·주민센터","도로·철도","하천·수면","토지이용","약국","병의원","도서관"]) await check(name).uncheck();
    await click(toggle);
    await p.waitForTimeout(350);
    const dong=p.locator(".map-label[data-dong]").first();
    const b=await dong.boundingBox();
    assert.ok(b);
    await p.mouse.click(b.x+b.width/2,b.y+b.height/2);
    const detail=p.locator(".map-detail");
    await detail.waitFor();
    assert.match(await detail.innerText(),/세대/);
    await click(toggle);
    await check("행정동 경계").uncheck();
    await click(toggle);
    await detail.waitFor({state:"detached"});
    await shot("samples");
    // Use the rendered colour, not camera internals, to hit a real sample.
    const png=await p.screenshot();
    const target=await p.evaluate(async b64=>{
      const img=new Image();
      img.src="data:image/png;base64,"+b64;
      await img.decode();
      const canvas=document.createElement("canvas");
      canvas.width=img.width;canvas.height=img.height;
      const ctx=canvas.getContext("2d");ctx.drawImage(img,0,0);
      const data=ctx.getImageData(0,0,img.width,img.height).data;
      let result;
      for(let y=Math.floor(img.height*.40);y<img.height*.72;y++){
        for(let x=25;x<img.width-80;x++){
          const i=4*(y*img.width+x), diff=data[i+2]-data[i+1];
          if(diff<25 || data[i]<=data[i+1]) continue;
          let score=0;
          for(let j=-1;j<=1;j++)for(let k=-1;k<=1;k++){
            const idx=i+4*(j*img.width+k);
            score+=data[idx+2]-data[idx+1];
          }
          if(!result || result.score<score) result={x:x+.5,y:y+.5,score};
        }
      }
      return result;
    },png.toString("base64"));
    assert.ok(target);
    if(touch)await p.touchscreen.tap(target.x,target.y);
    else await p.mouse.click(target.x,target.y);
    await detail.waitFor();
    assert.match(await detail.innerText(),/지형 취약성 추정 · 높음/);
    assert.match(await detail.innerText(),/하천 대비 상대고도/);
    await shot("selected");
    await click(toggle);
    await click(flood);
    await click(toggle);
    await key.waitFor({state:"detached"});
    await detail.waitFor({state:"detached"});
    assert.equal(requests,width===320?2:1);
    assert.deepEqual(errors,[]);
    console.log(width,"loading, legend, dialog, dong, controls OK");
    await p.close();
  }
}finally{await browser.close()}
