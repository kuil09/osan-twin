// Isolated browser checks. Never launch map apps or access the user's clipboard.
import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {join} from "node:path";
import {chromium,webkit} from "playwright-core";

const origin=new URL(process.argv[2] ?? "http://localhost:3000").origin;
const isWebKit=process.argv.includes("--webkit");
const hasKey=!process.argv.includes("--no-navi");
const out=process.env.SHOT_DIR;
if (out) await mkdir(out,{recursive:true});
assert.ok(origin==="https://osan-twin.vercel.app" || ["localhost","127.0.0.1","[::1]"].includes(new URL(origin).hostname));
const browser=isWebKit ? await webkit.launch() : await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const errors=[];
async function visit(width,device,market=false) {
  const page=await browser.newPage({viewport:{width,height:width===320?624:844},hasTouch:device!=="desktop",
    userAgent:device==="desktop" ? undefined : device==="android" ? "Mozilla/5.0 (Linux; Android 15) AppleWebKit/537.36 Chrome/136 Mobile Safari/537.36" :
      "Mozilla/5.0 (iPhone; CPU iPhone OS 18_4 like Mac OS X) AppleWebKit/605.1.15 Version/18.4 Mobile/15E148 Safari/604.1",
    serviceWorkers:"block",locale:"ko-KR",timezoneId:"Asia/Seoul"});
  page.on("pageerror",err=>errors.push(err.message));
  page.setDefaultTimeout(16000);
  const external=[];
  let fail;
  await page.route("**/*",route=>{
    const req=route.request(),url=new URL(req.url());
    if (url.origin!==origin) {
      if (url.hostname==="cdn.jsdelivr.net" && url.pathname.startsWith("/gh/orioncactus/pretendard@")) return route.abort();
      external.push(url.hostname);
      if (url.hostname==="t1.kakaocdn.net" && fail) return fail(route);
      return route.abort();
    }
    if (req.method()!=="GET") return route.abort();
    if (url.pathname.startsWith("/api/") && !/^\/api\/(?:data\/|bus-stops)/.test(url.pathname))
      return route.fulfill({status:503,json:{error:"offline"}});
    return route.continue();
  });
  await page.addInitScript(block=>{
    localStorage.setItem("osan-home",JSON.stringify({name:"private-test",lat:37.138489,lon:127.085036}));
    Object.defineProperty(navigator,"clipboard",{value:{writeText:async value=>{
      if (block) throw new Error("test");
      window.copied=value;
    }}});
    window.navigations=[];
    window.initialized=0;
  },width===320);
  const name=market?"고객지원센터":"오산시청";
  const address=market?"경기도 오산시 오산로272번길 22":"경기도 오산시 성호대로 141";
  const slug=market?"/market/osaek#center":"/#site-osan-city-hall";
  const res=await page.goto(origin+slug,{waitUntil:"domcontentloaded"});
  assert.equal(res.status(),200);
  const trigger=page.locator("a[data-directions]").first();
  await trigger.waitFor();
  const webLink=await trigger.getAttribute("href");
  assert.ok(webLink.includes(encodeURIComponent(name)),name);
  assert.equal(await trigger.getAttribute("target"),"_blank");
  const modal=page.getByRole("dialog",{name:"길찾기",exact:true});
  const open=async ()=>{
    if (device==="desktop") await trigger.press("Enter");
    else await trigger.tap();
    await modal.getByRole("button",{name:"주소 복사"}).waitFor();
  };
  const ready=async()=>{
    await modal.waitFor({state:"detached"});
    await page.waitForFunction(()=>!history.state?.osanPageViewer);
    assert.equal(page.url(),origin+slug);
    await trigger.waitFor();
  };
  await open();
  assert.equal(await modal.getByText(name,{exact:true}).count(),1);
  assert.equal(await modal.getByText(address,{exact:true}).count(),1);
  assert.equal(await modal.getByRole("link",{name:/카카오맵/}).getAttribute("href"),webLink);
  const mobile=device!=="desktop";
  const nav=modal.getByRole("button",{name:/카카오내비/});
  assert.equal(await nav.count(),Number(hasKey && mobile));
  const links=await modal.locator("a").evaluateAll(nodes=>nodes.map(n=>({href:n.getAttribute("href"),rel:n.rel})));
  assert.ok(links.every(({href,rel})=>rel.includes("noreferrer") && !/37\.138489|127\.085036|private-test|#site-/.test(href)));
  assert.ok(links.some(({href})=>href.startsWith("https://map.naver.com/p/search/")));
  assert.equal(links.filter(({href})=>href.startsWith("https://maps.apple.com")).length,Number(device==="ios"));
  assert.equal(links.filter(({href})=>/^(intent|nmap):/.test(href)).length,mobile?3:0);
  if (mobile) {
    for (const mode of ["public","walk","car"]) assert.ok(links.some(({href})=>
      href.startsWith((device==="android"?"intent":"nmap")+"://route/"+mode+"?dlat=")));
  }
  assert.ok(await modal.evaluate(d=>d.scrollWidth<=d.clientWidth+1 && d.getBoundingClientRect().bottom<=innerHeight+1
    && [...d.querySelectorAll("button,a")].every(el=>el.getBoundingClientRect().height>=43)));
  assert.deepEqual(external,[]);
  if (out) await page.screenshot({path:join(out,device+"-"+width+".png")});
  await modal.getByRole("button",{name:"주소 복사"}).click();
  if (width===320) assert.equal(await modal.getByRole("textbox").inputValue(),address);
  else assert.equal(await page.evaluate(()=>window.copied),address);
  await page.keyboard.press("Escape");
  await ready();
  assert.ok(await trigger.evaluate(el=>document.activeElement===el));
  await open();
  await page.goBack();
  await ready();
  if (mobile && hasKey) {
    await open();
    let release;
    const waiting=new Promise(resolve=>{release=resolve;});
    fail=async route=>{await waiting;await route.abort();};
    const requested=page.waitForRequest("https://t1.kakaocdn.net/**");
    await nav.click();
    const req=await requested;
    assert.equal(req.headers().referer,origin+"/");
    assert.ok(await modal.getByRole("button",{name:/연결 중/}).isDisabled());
    if (market) {
      await modal.getByRole("button",{name:"닫기"}).click();
      await ready();
      release();
      await page.waitForFunction(()=>!document.querySelector('script[src*="kakaocdn"]'));
      await open();
    } else {
      release();
      await modal.getByText(/연결하지 못했어요/).waitFor();
    }
    await page.evaluate(()=>{
      window.Kakao={isInitialized:()=>window.initialized>0,init:key=>{
        if (!key || typeof key!=="string") throw new Error("Configuration missing");
        window.initialized++;
        window.Kakao.Navi={start:p=>window.navigations.push(p)};
      }};
    });
    await nav.click();
    await modal.getByText(/앱이 열리지 않으면/).waitFor();
    const [count,points]=await page.evaluate(()=>[window.initialized,window.navigations]);
    assert.equal(count,1);
    assert.deepEqual(points,[{name,x:market?127.07083:127.077485,y:market?37.15095:37.149856,coordType:"wgs84"}]);
    assert.deepEqual(external,["t1.kakaocdn.net"]);
    await modal.getByRole("button",{name:"닫기"}).click();
    await ready();
  }
  await page.close();
  console.log(device,width,name,"OK");
}
try {
  await visit(390,isWebKit?"ios":"android");
  await visit(320,"ios",true);
  if (!isWebKit) await visit(1280,"desktop");
  assert.deepEqual(errors,[]);
} finally {await browser.close();}
