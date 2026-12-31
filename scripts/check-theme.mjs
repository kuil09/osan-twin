// SHOT_DIR=/tmp/theme WIDTHS=320,390,1280 node scripts/check-theme.mjs http://localhost:3000
// Measure visible text on solids. For glass, use the worst contrast possible
// over any sRGB backdrop. Skip gradients, filters and uncovered images.
import assert from "node:assert/strict";
import {mkdir,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {chromium} from "playwright-core";

const root=new URL(process.argv[2] || "http://localhost:3000");
assert.ok(["localhost","127.0.0.1","[::1]"].includes(root.hostname)||root.origin==="https://osan-twin.vercel.app");
const widths=(process.env.WIDTHS || "320,390,1280").split(",").map(Number);
assert.ok(widths.length && widths.every(w=>Number.isInteger(w)&&w>=300&&w<=2560));
const out=process.env.SHOT_DIR;
if(out) await mkdir(out,{recursive:true});

function audit(){
  const style=el=>getComputedStyle(el);
  const rgb=color=>/^rgb\(\d+, \d+, \d+\)$/.test(color) ? color.match(/\d+/g).map(Number) : null;
  function background(el){
    let layer;
    for(let n=el;n;n=n.parentElement){
      const s=style(n);
      if(+s.opacity<1 || s.filter!=="none" || s.mixBlendMode!=="normal")return;
      if(layer)continue;
      if(s.backgroundImage!=="none")return;
      if(s.backgroundColor==="rgba(0, 0, 0, 0)")continue;
      const color=rgb(s.backgroundColor);
      if(color)layer={low:color,high:color};
      else{
        const rgba=/^rgba[(]([0-9]+), ([0-9]+), ([0-9]+), (0?[.][0-9]+)[)]$/.exec(s.backgroundColor);
        if(!rgba || Number(rgba[4])<.9)return;
        const a=Number(rgba[4]),channels=rgba.slice(1,4).map(Number);
        layer={low:channels.map(c=>Math.floor(a*c)),high:channels.map(c=>Math.ceil(a*c+255*(1-a))),glass:true};
      }
    }
    return layer;
  }
  function luminance(color){
    const [r,g,b]=color.map(n=>n/255).map(c=>c<=.04045 ? c/12.92 : ((c+.055)/1.055)**2.4);
    return .2126*r+.7152*g+.0722*b;
  }
  function visible(range,el){
    return Array.from(range.getClientRects()).some(rect=>{
      const x=(Math.max(rect.left,0)+Math.min(rect.right,innerWidth))/2;
      const y=(Math.max(rect.top,0)+Math.min(rect.bottom,innerHeight))/2;
      return rect.width>0 && rect.height>0 && el.contains(document.elementFromPoint(x,y));
    });
  }
  const failures=[],overflow=[],selected=new Set();
  let measured=0, glass=0, map=0, uncertain=0, minimum=Infinity;
  const walk=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);
  const range=document.createRange();
  while(walk.nextNode()){
    const n=walk.currentNode, el=n.parentElement;
    if(!n.textContent.trim()||!el||el.closest("script,style,svg,option,:disabled,[aria-disabled=true]"))continue;
    const r=el.getBoundingClientRect();
    if(!r.width||!r.height||r.top>=innerHeight||r.bottom<=0||r.left>=innerWidth||r.right<=0)continue;
    range.selectNodeContents(n);
    if(!visible(range,el))continue;
    const active=el.closest('[aria-pressed=true],[aria-current=page],[aria-selected=true],a.active');
    if(active)selected.add(active.innerText.trim().slice(0,28));
    const s=style(el),fg=rgb(s.color),bg=background(el);
    if(!fg||!bg){uncertain++;continue;}
    const a=luminance(fg);
    const b=Math.max(luminance(bg.low),Math.min(a,luminance(bg.high)));
    if(bg.glass)glass++;
    if(el.closest(".map-labels"))map++;
    const ratio=(Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    const px=parseFloat(s.fontSize),target=px>=24 || (px>=18.67 && +s.fontWeight>=700) ? 3 : 4.5;
    measured++;minimum=Math.min(minimum,ratio);
    if(ratio<target) failures.push({text:n.textContent.trim().slice(0,36),ratio:+ratio.toFixed(3),target,fg,bg,active:!!active});
  }
  // Measure outer containers, not intentional carousels or ellipsised text.
  for(const el of document.querySelectorAll("html,.topbar,.traffic-controls,.home-dock,.daily-brief,.register-actions,.home-sheet,.pin-list,.calendar-switch,.cal-body,.civic-feed,.bus-panel,.sources-page")){
    const r=el.getBoundingClientRect();
    if(r.width && r.bottom>0 && r.top<innerHeight && el.scrollWidth>el.clientWidth+1 &&
      (el===document.documentElement || !["scroll","auto"].includes(style(el).overflowX)))
      overflow.push([el.className||el.tagName,el.scrollWidth-el.clientWidth]);
  }
  return {measured,glass,map,uncertain,minimum:measured?+minimum.toFixed(3):null,selected:[...selected],failures,overflow};
}

const report=[],errors=[];
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try{
  const shared=await browser.newContext();
  const cache=new Map();
  const get=path=>{
    if(!cache.has(path))cache.set(path,shared.request.get(new URL(path,root).href).then(async r=>{
      assert.ok(r.ok(),path+" "+r.status());return r.json();
    }));
    return cache.get(path);
  };
  for(const width of widths){
    const page=await browser.newPage({viewport:{width,height:width===320?640:844},hasTouch:width<700,isMobile:width<700,
      timezoneId:"Asia/Seoul",reducedMotion:"reduce",serviceWorkers:"block"});
    page.setDefaultTimeout(15000);
    page.on("pageerror",err=>errors.push([width,err.message]));
    await page.route("**/*",async route=>{
      const req=route.request(),url=new URL(req.url()),path=url.pathname;
      if(url.origin!==root.origin)return route.abort();
      if(req.method()==="GET" && (!path.startsWith("/api/")||path.startsWith("/api/data/")))return route.continue();
      const json=value=>route.fulfill({json:value});
      if(path==="/api/arrivals")return json({station_id:url.searchParams.get("stationId"),status:"ok",
        checked_at:new Date().toISOString(),arrivals:[{route_name:"7",next_stop:"모의 도착 정보",predict_min:"5"}],routes:[]});
      if(["/api/bus-stops","/api/calendar","/api/civic-feed"].includes(path))return json(await get(path));
      if(path==="/api/nearby")return json({...await get("/api/calendar"),stop:null,stops:[],routes:[],places:[],open_places:[],life_places:[],changes:[],life:null});
      if(path==="/api/places")return json({});
      return route.fulfill({status:503});
    });
    const button=(name,scope=page)=>scope.getByRole("button",{name,exact:true}).first();
    const panel=page.locator(".detail-sheet");
    const close=async()=>{
      await panel.locator(".sheet-close").click();
      await panel.waitFor({state:"detached"});
    };
    async function capture(screen){
      await page.mouse.move(1,1);
      await page.evaluate(()=>document.fonts.ready);
      if(out)await page.screenshot({path:join(out,width+"-"+screen+".png"),animations:"disabled"});
      const result=await page.evaluate(audit);
      report.push({width,screen,...result});
      console.log(width,screen,"checked",result.measured,"skipped",result.uncertain,"low",result.failures.length,
        "overflow",result.overflow,"selected",result.selected.join("/"));
      assert.ok(result.measured+result.uncertain>0,"No visible text");
    }
    async function keyboard(start,expected){
      await start.focus();
      const before=await expected.evaluate(el=>{
        const s=getComputedStyle(el);
        return [s.outline,s.outlineOffset,s.boxShadow].join("|");
      });
      await page.keyboard.press("Tab");
      const state=await expected.evaluate((el,previous)=>{
        const s=getComputedStyle(el),r=el.getBoundingClientRect();
        return el===document.activeElement && el.matches(":focus-visible") &&
          (s.outlineStyle!=="none" && parseFloat(s.outlineWidth)>0 || s.boxShadow!=="none") &&
          [s.outline,s.outlineOffset,s.boxShadow].join("|")!==previous &&
          (el.tagName==="CANVAS" || el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)));
      },before);
      if(!state)errors.push([width,"Tab focus",await expected.evaluate(el=>el.innerText||el.tagName)]);
    }
    try{
      await page.goto(root.href,{waitUntil:"domcontentloaded"});
      await page.locator(".register-sheet .home-save:enabled").waitFor({timeout:40000});
      assert.ok(await page.evaluate(()=>{
        const meta=document.querySelector('meta[name="theme-color"]')?.content;
        return meta && meta===getComputedStyle(document.documentElement).getPropertyValue("--header").trim();
      }),"Theme colour and header must match");
      const saved=page.locator(".topbar .saved-shortcut");
      await keyboard(page.locator(".topbar a.active"),saved);
      await capture("01-register");
      await saved.click();
      const stop=panel.locator('.pin-row[data-place^="stop:"] .pin-open').first();
      await stop.waitFor();
      await capture("02-pins");
      await stop.click();
      await panel.locator(".bus-eta").waitFor();
      await capture("03-stop");
      await close();
      await page.locator(".register-sheet .calendar-open").click();
      await panel.locator(".cal-month").waitFor();
      await capture("04-calendar");
      const tab=name=>button(name,panel);
      await tab("장기 행사").click();
      await panel.locator('.calendar-switch [aria-pressed=true]').filter({hasText:"장기 행사"}).waitFor();
      await capture("05-periods");
      await keyboard(tab("장기 행사"),tab("공지·소식"));
      await page.keyboard.press("Enter");
      await panel.locator(".cal-notices").waitFor();
      await capture("06-notices");
      await close();
      await page.locator(".register-sheet .civic-open").click();
      await tab("오산시장").click();
      await capture("07-mayor");
      await tab("국회의원").click();
      await capture("08-member");
      await close();
      await page.locator('.topbar a[href="/sources"]').click();
      await page.locator(".sources-page h1").waitFor();
      await capture("09-sources");
      await page.locator('.source-navlinks [href="#apartments"]').click();
      const link=page.locator('#apartments a[href="/apt"]');
      await link.waitFor();
      assert.equal(await link.evaluate(el=>getComputedStyle(el).textDecorationLine),"underline");
      await capture("10-source-links");
      await page.goto(new URL("/map",root).href,{waitUntil:"domcontentloaded"});
      const canvas=page.locator("canvas.map-canvas");
      await canvas.waitFor({timeout:40000});
      await page.locator(".map-labels button").first().waitFor();
      await keyboard(page.locator('.topbar a[href="/sources"]'),canvas);
      await capture("11-map-focus");
      const current=report.at(-1);
      assert.ok(current.map>0,"No visible map text inspected");
    }catch(error){
      errors.push([width,error.message.slice(0,320)]);
      if(out)await page.screenshot({path:join(out,width+"-failed.png")});
    }finally{await page.close();}
  }
  await shared.close();
}finally{await browser.close();}
if(out)await writeFile(join(out,"theme-report.json"),JSON.stringify({report,errors},null,2));
const lows=report.flatMap(r=>r.failures);
const pairs=new Map(lows.map(f=>[[f.fg,f.bg,f.target].join("/"),f]));
console.log("Low contrast samples",Array.from(pairs.values()).slice(0,12));
assert.deepEqual(errors,[]);
assert.deepEqual(report.flatMap(r=>r.overflow),[]);
assert.equal(lows.length,0,"Visible WCAG AA text contrast failures");
