// node scripts/check-share.mjs http://localhost:3522 [--webkit]
// No native sharing, clipboard writes, uploads or third-party data requests.
import assert from "node:assert/strict";
import {mkdir,readFile,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";
import {PNG} from "pngjs";
import jsQR from "jsqr";
import ts from "typescript";

const origin=new URL(process.argv[2] ?? "http://localhost:3000").origin;
const code=await readFile(new URL("../src/lib/share.ts",import.meta.url),"utf8");
const {shareHref,publicOrigin}=await import("data:text/javascript,"+encodeURIComponent(
  ts.transpileModule(code,{compilerOptions:{module:ts.ModuleKind.ESNext,target:ts.ScriptTarget.ES2022}}).outputText));
assert.ok(origin===publicOrigin || ["localhost","127.0.0.1","[::1]"].includes(new URL(origin).hostname));
const out=process.env.SHOT_DIR;
if (out) await mkdir(out,{recursive:true});
const isWebKit=process.argv.includes("--webkit");
const station={id:"osan-station",kind:"site",name:"오산역"};
const href=shareHref(station);
const local=url=>origin+new URL(url).pathname+new URL(url).search;
const branch="오산시 소리울도서관";
const placeCases=[
  station,
  {kind:"clinic",id:"B2100465",name:"해독한의원"},
  {kind:"pharmacy",id:"C2107602",name:"고현약국"},
  {kind:"office",id:"중앙동 행정복지센터",name:"중앙동 행정복지센터"},
  {kind:"school",id:"오산중학교",name:"오산중학교"},
  {kind:"library",id:branch,name:branch},
  {kind:"shop",id:"pl-014",name:"조아미용실"},
];

async function meta(link,title) {
  const response=await fetch(local(link),{headers:{"user-agent":"facebookexternalhit/1.1"}});
  assert.equal(response.status,200);
  const html=(await response.text()).split("</head>")[0];
  const field=(key)=>html.match(new RegExp('<meta (?:property|name)="'+key+'" content="([^"]*)"'))?.[1];
  assert.equal(field("og:title"),title);
  assert.equal(field("og:site_name"),"오산 트윈");
  assert.equal(field("og:locale"),"ko_KR");
  assert.ok(field("og:description")?.length>10);
  assert.equal(field("og:url"),link);
  assert.equal(field("og:image"),publicOrigin+"/clay/osan-preview.png");
  assert.equal(field("og:image:width"),"1200");
  assert.equal(field("og:image:height"),"630");
  assert.equal(field("twitter:card"),"summary_large_image");
  assert.equal(field("twitter:image"),field("og:image"));
  assert.equal(html.match(/<link rel="canonical" href="([^"]+)"/)?.[1],link);
  assert.ok(html.includes('rel="icon" href="/favicon.ico'));
  assert.ok(html.includes('rel="apple-touch-icon" href="/clay/osan-touch.png'));
}

if (!isWebKit) {
  await meta(publicOrigin+"/","오산 트윈");
  await meta(href,"오산역 · 오산 트윈");
  for(const file of ["clay/osan-preview.png","clay/osan-touch.png","clay/osan-twin.png","favicon.ico"]) {
    const res=await fetch(origin+"/"+file);
    assert.equal(res.status,200);
    assert.match(res.headers.get("content-type"),/^image\//);
    assert.deepEqual(Buffer.from(await res.arrayBuffer()),await readFile(
      new URL(file==="favicon.ico" ? "../src/app/"+file : "../public/"+file,import.meta.url)),file);
  }
  for(const route of ["/?place=site-aaaaaaaaaaaaaa","/?place=javascript%3Aalert","/market/osaek"+new URL(href).search,"/?place=a&place=b"]) {
    const response=await fetch(origin+route,{headers:{"user-agent":"facebookexternalhit/1.1"}});
    assert.equal(response.status,404);
    assert.match(await response.text(),/페이지를 찾을 수 없어요/);
  }
  console.log("OG, canonical, 4 brand files and invalid links OK");
}

function decode(bytes,url) {
  const {data,width,height}=PNG.sync.read(bytes);
  assert.equal(width,1080);
  assert.equal(height,1080);
  const value=jsQR(new Uint8ClampedArray(data),width,height)?.data;
  assert.equal(value,url,"A QR reader should decode the complete public permalink from the saved pixels");
  return value;
}
const browser=isWebKit ? await webkit.launch() :
  await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
// The sharing panel is interactive before the lazy 3D chunk mounts. Wait only
// before deliberately unloading a page, so WebKit won't cancel that request.
// The map container also mounts on WebKit without WebGL.
async function waitForMapModule(page) {
  if(isWebKit)await page.locator(".map-canvas").first().waitFor({state:"attached"});
}
const errors=[];
async function client(width,mode) {
  const page=await browser.newPage({viewport:{width,height:width<=320?625:844},hasTouch:width<820,
    serviceWorkers:"block",acceptDownloads:true,locale:"ko-KR",timezoneId:"Asia/Seoul"});
  page.setDefaultTimeout(14000);
  page.on("pageerror",err=>errors.push(err.message));
  await page.route("**/*",route=>{
    const request=route.request(),url=new URL(request.url());
    if(url.origin!==origin || request.method()!=="GET")return route.abort();
    if(url.pathname.startsWith("/api/") && !/^\/api\/(?:data\/|bus-stops)/.test(url.pathname))
      return route.fulfill({status:503,json:{error:"offline"}});
    return route.continue();
  });
  await page.addInitScript(mode=>{
    if(mode==="native")localStorage.setItem("osan-home",JSON.stringify({name:"private-home-in-test",lat:37.138489,lon:127.085036}));
    if(mode==="blocked") {
      const original=HTMLCanvasElement.prototype.toBlob;
      let fail=true;
      HTMLCanvasElement.prototype.toBlob=function(callback,...args) {
        if(fail && this.width===1080 && this.height===1080){
          fail=false;
          queueMicrotask(()=>callback(null));
          return;
        }
        return original.call(this,callback,...args);
      };
    }
    window.shared=[];
    window.copied=[];
    Object.defineProperty(navigator,"share",{value:mode==="native" ? async arg=>{
      const file=arg.files?.[0];
      window.shared.push(file ? {file:file.name,src:await new Promise(resolve=>{
        const r=new FileReader();r.onload=()=>resolve(r.result);r.readAsDataURL(file);
      })}:arg);
      if(window.cancelSend)throw new DOMException("Canceled","AbortError");
    } : undefined});
    Object.defineProperty(navigator,"canShare",{value:arg=>arg.files?.[0]?.type==="image/png"});
    Object.defineProperty(navigator,"clipboard",{value:{writeText:async url=>{
      if(mode==="blocked") throw new DOMException("Not allowed","NotAllowedError");
      window.copied.push(url);
    }}});
  },mode);
  return page;
}
const button=(parent,name)=>parent.getByRole("button",{name,exact:true}).first();
const shot=(page,name)=>out && page.screenshot({path:join(out,name+".png")});
async function fit(page) {
  const overflow=await page.evaluate(()=>{
    const d=document.querySelector("dialog[open]");
    return (document.documentElement.scrollWidth>innerWidth+1) || (d && (d.scrollWidth>d.clientWidth+1 ||
      d.getBoundingClientRect().left<0 || d.getBoundingClientRect().right>innerWidth+1));
  });
  assert.ok(!overflow,"No horizontal clipping");
}

try {
  for(const [mode,width] of [["native",390],["blocked",320],["copy",1220]]) {
    const page=await client(width,mode);
    const target=button(page,"오산역 공유하기");
    await page.goto(origin+"/#site-osan-station",{waitUntil:"domcontentloaded"});
    await target.click();
    const dialog=page.locator("dialog[open]");
    if(mode==="blocked") {
      await dialog.getByRole("alert").waitFor();
      await button(dialog,"다시 시도").click();
    }
    await dialog.getByAltText("오산역 안내 이미지").waitFor();
    const preview=dialog.getByAltText("오산역 안내 이미지");
    const summary=await preview.evaluate(el=>document.getElementById(el.getAttribute("aria-describedby"))?.textContent);
    assert.match(summary,/공항버스/);
    assert.doesNotMatch(summary,/private-home|37\.138489|127\.085036|집에서/);
    const formats=["안내 이미지","이름 QR"];
    const choices=dialog.getByRole("group",{name:"공유 형식"}).getByRole("button");
    assert.deepEqual(await choices.allTextContents(),formats);
    for (const [i,kind] of formats.entries()) {
      if (i)await button(dialog,kind).click();
      assert.equal(await choices.nth(i).getAttribute("aria-pressed"),"true");
      const image=dialog.getByAltText("오산역 "+kind);
      await image.waitFor();
      await image.evaluate(img=>img.decode());
      await fit(page);
      const label=["card","name-qr"][i];
      await shot(page,mode+"-"+label);
      const link=dialog.getByRole("link",{name:kind+" 저장",exact:true});
      const file=["osan-place.png","osan-name-qr.png"][i];
      assert.equal(await link.getAttribute("download"),file);
      if (mode==="native") {
        await button(dialog,kind+" 공유").click();
        await page.waitForFunction(n=>window.shared.length===n,i+1);
        const payload=await page.evaluate(()=>window.shared.at(-1));
        assert.equal(payload.file,file);
        assert.match(payload.src,/^data:image\/png;base64,/);
        const bytes=Buffer.from(payload.src.split(",")[1],"base64");
        decode(bytes,href);
        if(out)await writeFile(join(out,file),bytes);
      } else {
        assert.equal(await button(dialog,kind+" 공유").count(),0);
        if(mode==="copy") {
          const event=page.waitForEvent("download");
          await link.click();
          const dl=await event;
          assert.equal(dl.suggestedFilename(),file);
          decode(await readFile(await dl.path()),href);
          await dl.delete();
        }
      }
    }
    if(mode==="native"){
      await page.evaluate(()=>window.cancelSend=true);
      await button(dialog,"링크 공유").click();
      const payloads=await page.evaluate(()=>window.shared.map(({file,title,url})=>({file,title,url})));
      assert.deepEqual(payloads[formats.length],{file:undefined,title:"오산역 · 오산 트윈",url:href});
      assert.equal(await dialog.getByRole("alert").count(),0);
    }
    await button(dialog,"링크 복사").click();
    if(mode==="blocked"){
      const manual=dialog.getByRole("textbox",{name:"공유할 장소 링크"});
      await manual.waitFor();
      assert.equal(await manual.inputValue(),href);
      assert.ok(await manual.evaluate(el=>el.selectionStart===0 && el.selectionEnd===el.value.length));
      await fit(page);
      await shot(page,"manual");
      await button(dialog,"닫기").click();
    }else{
      await page.waitForFunction(()=>window.copied.length===1);
      assert.deepEqual(await page.evaluate(()=>window.copied),[href]);
      if(mode==="native")await page.goBack();else await page.keyboard.press("Escape");
    }
    await dialog.waitFor({state:"detached"});
    await target.waitFor();
    await page.waitForFunction(()=>document.activeElement?.getAttribute("aria-label")==="오산역 공유하기");
    await waitForMapModule(page);
    await page.close();
    console.log(mode,width,"share, fallback and focus OK");
  }

  const page=await client(390,"copy");
  for (const place of placeCases) {
    const url=shareHref(place);
    const res=await page.goto(local(url),{waitUntil:"domcontentloaded"});
    assert.equal(res.status(),200,place.kind);
    const target=button(page,place.name+" 공유하기");
    await target.waitFor();
    if(["clinic","shop"].includes(place.kind)){
      await waitForMapModule(page);
      await page.reload({waitUntil:"domcontentloaded"});
      await target.waitFor();
      if(!isWebKit) {
        const label=page.locator(".map-labels button[aria-current=true]").filter({hasText:place.name});
        await label.waitFor({timeout:30000});
        assert.equal(await page.locator(".map-labels button").filter({hasText:place.name}).count(),1);
        await shot(page,"selected-"+place.kind);
      }
    }
    assert.equal(await page.evaluate(()=>localStorage.getItem("osan-home")),null);
    await page.waitForFunction(link=>document.querySelector('link[rel="canonical"]')?.href===link,url);
    assert.equal(await page.title(),place.name+" · 오산 트윈");
    await fit(page);
    let visit;
    if(place.kind==="clinic"){
      const days=page.getByRole("group",{name:"진료 날짜 선택"}).getByRole("button");
      await days.nth(2).click();
      const plan=page.locator(".opening-plan").first();
      const date=await plan.locator("time").getAttribute("datetime");
      const hours=await plan.locator("b").allTextContents();
      visit={date:date.replaceAll("-","."),hours:hours[0] || "방문 전 전화 문의"};
    }
    await target.click();
    const dialog=page.locator("dialog[open]");
    const card=dialog.getByAltText(place.name+" 안내 이미지");
    await card.waitFor();
    if(visit){
      const text=await card.evaluate(el=>document.getElementById(el.getAttribute("aria-describedby"))?.textContent);
      assert.ok(text.includes(visit.date) && text.includes(visit.hours),"Printed date and hours must match the chosen visit");
      await shot(page,"chosen-visit");
    }
    await fit(page);
    await button(dialog,"링크 복사").click();
    await page.waitForFunction(()=>window.copied.length===1);
    assert.deepEqual(await page.evaluate(()=>window.copied),[url]);
    await button(dialog,"닫기").click();
    await dialog.waitFor({state:"detached"});
    await page.waitForFunction(()=>!history.state?.osanPageViewer);
    await shot(page,"open-"+place.kind);
    await waitForMapModule(page);
    await page.goBack();
    await target.waitFor({state:"hidden"});
    assert.equal(new URL(page.url()).search,"");
    console.log(place.kind,"same detail and link with no registered home");
  }
  await page.close();
  assert.deepEqual(errors,[]);
} finally {
  await browser.close();
}
