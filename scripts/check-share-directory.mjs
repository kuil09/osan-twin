// node scripts/check-share-directory.mjs http://localhost:3521 [--webkit]
// SHOT_DIR is optional. The browser never calls a provider or the native share UI.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { registerHooks } from "node:module";
import { chromium, webkit } from "playwright-core";
import QRCode from "qrcode";
import ts from "typescript";

const args = process.argv.slice(2);
const root = new URL(args.find(arg => !arg.startsWith("--")) ?? "http://localhost:3521");
assert.ok(["http:", "https:"].includes(root.protocol) && !root.username && !root.password);
const out = process.env.SHOT_DIR;
if (out) await mkdir(out, { recursive: true });
const engine = args.includes("--webkit") ? "webkit" : "chrome";

// Read the same reviewed public identifiers as the build, including two bus
// platforms with identical names. Plain node needs to handle the TS sources.
const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(id, ctx, next) {
    if (!ctx.parentURL?.startsWith(src.href) || (!id.startsWith(".") && !id.startsWith("@/"))) return next(id, ctx);
    const url = id.startsWith("@/") ? new URL(id.slice(2), src) : new URL(id, ctx.parentURL);
    if (url.pathname.endsWith(".json")) return {url:url.href, shortCircuit:true, importAttributes:{type:"json"}};
    return next(url.href + (url.pathname.endsWith(".ts") ? "" : ".ts"), ctx);
  },
  load(url, ctx, next) {
    if (!url.startsWith(src.href) || !url.endsWith(".ts")) return next(url,ctx);
    const source = ts.transpileModule(readFileSync(new URL(url),"utf8"), {
      compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext},
    }).outputText;
    return {format:"module",source,shortCircuit:true};
  },
});
const { buildings, facilities } = await import("../src/app/market/osaek/guide.ts");
const { rentalPlaces } = await import("../src/lib/osan-rentals.ts");
const { shareHref } = await import("../src/lib/share.ts");
const { rentalId, sharedStreet, sharingFeed } = await import("../src/lib/share-eligibility.ts");
const { payKey } = await import("../src/lib/osaek-search.ts");
const { seoulDay } = await import("../src/lib/service-day.ts");
const day = seoulDay(new Date()).date;
const readArchive = file => JSON.parse(readFileSync(new URL("lib/live/" + file + ".json",src),"utf8"));

// Stub the two API calls with reviewed local rows. Use late entries so a bug
// that limits matching to the visible page cannot pass. No live directory reads.
const feeds = new Map();
function directory(kind, file, path) {
  const archive = readArchive(file);
  const target = archive.items.findLast(row => kind === "pay" ? row.point : /\d+호/.test(row.address));
  assert.ok(target && archive.items.indexOf(target) >= 32, "A later public row is required for " + kind);
  const entries = [...archive.items.slice(0,32),target];
  const feed = sharingFeed(kind, archive, entries, day);
  assert.ok(feed.shareThrough && feed.items.at(-1).shareable !== false, "Refresh the reviewed " + kind + " archive before testing");
  feeds.set(path,{...feed,asOf:archive.asOf,stale:day!==archive.asOf,archived:true,registrations:entries.length});
  return {kind,id:kind === "pay" ? payKey(target) : target.id,name:target.name,address:sharedStreet(target.address),path};
}
const rental = rentalPlaces.find(row => row.name === "소리울도서관" && row.kind === "room");
const building = buildings.find(row => row.shops.length > 1);
const tenant = building.shops.at(-1);
assert.equal(facilities.length,5);
const cases = [
  directory("pay","osaek-reviewed","/api/osaek-pay"),
  directory("academy","academy-directory","/api/academies"),
  {kind:"rental",id:rentalId(rental),name:rental.name,address:rental.address},
  {kind:"market",id:building.id+"/"+tenant.name,name:tenant.name,address:building.address},
  ...facilities.map(({id,name,address}) => ({kind:"visit",id,name,address})),
];
assert.equal(new Set(cases.map(place => shareHref(place))).size,cases.length);

const browser = engine === "webkit" ? await webkit.launch() :
  await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});

async function verifyImage(image, expected, qr) {
  await image.waitFor();
  const { modules } = QRCode.create(expected,{errorCorrectionLevel:"Q"});
  const valid = await image.evaluate(async (img, {size, modules, qr}) => {
    await img.decode();
    if (!img.src.startsWith("blob:") || img.naturalWidth !== 1080 || img.naturalHeight !== 1080) return false;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 1080;
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img,0,0);
    const region = qr ? 1080 : 360;
    const unit = Math.floor(region / (size + 8));
    const offset = Math.floor((region - size * unit) / 2 + unit / 2);
    const pixels = ctx.getImageData(0,0,1080,1080).data;
    for (let row=0;row<size;row++) for (let col=0;col<size;col++) {
      const x = (qr ? 0 : 652) + offset + col * unit;
      const y = (qr ? 0 : 659) + offset + row * unit;
      const i = (1080 * y + x) * 4;
      if ((pixels[i] < 128) !== !!modules[row * size + col] || pixels[i+3] !== 255) return false;
    }
    return true;
  }, {size:modules.size,modules:Array.from(modules.data),qr});
  assert.ok(valid,"The visible PNG must encode the exact canonical place link");
}

async function check(place) {
  const {kind,id,name,address,path} = place;
  const label = kind === "visit" ? "visit-" + id : kind;
  const url = new URL(shareHref(place));
  assert.equal(url.pathname,["market","visit"].includes(kind) ? "/market/osaek" : "/");
  assert.match(url.search,new RegExp("^\\?place=" + kind + "-[a-z0-9]{14}$"));
  const page = await browser.newPage({
    viewport:{width:390,height:844},hasTouch:true,reducedMotion:"reduce",serviceWorkers:"block",
    timezoneId:"Asia/Seoul",locale:"ko-KR",acceptDownloads:false,
  });
  const errors = [], requested = [];
  page.setDefaultTimeout(12000);
  page.on("pageerror",error => errors.push(error.message.slice(0,140)));
  await page.context().route("**/*",route => {
    const request = route.request();
    const u = new URL(request.url());
    if (u.origin !== root.origin || request.method() !== "GET") return route.abort();
    if (u.pathname.startsWith("/api/")) {
      if (!feeds.has(u.pathname)) return route.fulfill({status:503,json:{error:"Offline test"}});
      requested.push(u.pathname+u.search);
      return route.fulfill({json:feeds.get(u.pathname)});
    }
    if (!request.isNavigationRequest() && ["xhr","fetch","eventsource","ping"].includes(request.resourceType()))
      return route.abort();
    return route.continue();
  });
  await page.addInitScript(()=>{
    Object.defineProperty(navigator,"share",{value:undefined});
    Object.defineProperty(navigator,"clipboard",{value:{writeText:async text=>{window.__shareClipboard=text}}});
  });
  const button = (name,scope=page)=>scope.getByRole("button",{name,exact:true});
  const share = button(name+" 공유하기");
  const dialog = page.getByRole("dialog",{name:name+" 공유하기",exact:true});
  const snapshot = async stage => {
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth <= innerWidth+1 &&
      [...document.querySelectorAll("dialog[open], .detail-sheet, [data-detail] section")].every(el=>el.scrollWidth<=el.clientWidth+1)),
      label+" "+stage+" horizontal overflow");
    if (out) await page.screenshot({path:out+"/"+engine+"-"+label+"-"+stage+".png",animations:"disabled"});
  };
  try {
    const result = await page.goto(new URL(url.pathname+url.search,root).href,{waitUntil:"domcontentloaded"});
    assert.equal(result?.status(),200,label+" page response");
    await share.waitFor();
    assert.equal(await share.count(),1);
    const scope = page.locator(url.pathname === "/" ? ".detail-sheet" : '[aria-label="오색시장 가게와 방문 안내"]');
    assert.ok((await scope.innerText()).includes(address), label+" selected address or bus direction");
    // Capture head metadata before navigation, but check it last so a preview
    // regression does not hide a broken in-app return path.
    const metadata = await page.evaluate(() => ({
      title:document.querySelector('meta[property="og:title"]')?.content,
      description:document.querySelector('meta[property="og:description"]')?.content,
      links:[...document.querySelectorAll('link[rel="canonical"], meta[property="og:url"]')]
        .map(node=>node.getAttribute("href") ?? node.getAttribute("content")),
    }));
    if (kind==="market") await scope.getByRole("heading",{name:/같은 건물의 다른 가게/}).waitFor();
    if (kind==="rental") await scope.getByRole("link",{name:/두드림홀/}).waitFor();
    await share.scrollIntoViewIfNeeded();
    await snapshot("detail");
    await share.tap();
    await dialog.waitFor();
    await verifyImage(dialog.getByAltText(name+" 안내 이미지",{exact:true}),url.href,false);
    await button("링크 복사",dialog).tap();
    await page.waitForFunction(()=>Boolean(window.__shareClipboard));
    assert.equal(await page.evaluate(()=>window.__shareClipboard),url.href);
    await snapshot("card");
    await button("QR 코드",dialog).tap();
    await verifyImage(dialog.getByAltText(name+" QR 코드",{exact:true}),url.href,true);
    await snapshot("qr");
    if (kind==="visit") await button("닫기",dialog).tap();
    else await page.goBack();
    await dialog.waitFor({state:"hidden"});
    await page.waitForFunction(()=>!history.state?.osanPageViewer);
    await share.waitFor();
    if (kind==="pay") {
      await page.locator(".merchant-sheet .sheet-back").tap();
      await page.getByRole("search",{name:"오색전 가맹점 찾기"}).waitFor();
    } else if (kind==="academy") {
      await button("학원·교습소 목록으로").tap();
      await page.getByRole("group",{name:"학원·교습소 조건"}).waitFor();
    } else if (kind==="rental") {
      await button("대여시설 목록으로").tap();
      await page.getByRole("button",{name:/도서관 공간/,pressed:true}).waitFor();
    } else {
      await scope.getByRole("button",{name:/^‹ /}).tap();
      const key = scope.locator("[data-return-key]").filter({hasText:name});
      await key.first().waitFor();
      assert.ok((await key.evaluateAll(nodes=>nodes.map(el=>el.dataset.returnKey))).includes(id));
    }
    await share.waitFor({state:"hidden"});
    assert.deepEqual(requested,path ? [path] : []);
    assert.deepEqual(errors,[]);
    assert.ok(metadata.title?.includes(name) && metadata.description?.includes(address),label+" preview title or address");
    if (kind==="academy") assert.ok(!/\d+호/.test(metadata.description));
    assert.deepEqual(metadata.links,[url.href,url.href],label+" canonical and Open Graph metadata");
    console.log("PASS",engine,label);
  } catch(error) {
    const panel = await page.evaluate(() => ({
      sheet:document.querySelector(".detail-sheet")?.className,
      search:!!document.querySelector('[role="search"]'),
      level:history.state?.level,
    })).catch(()=>null);
    console.error("FAIL",engine,label,panel,errors,requested,error.message.slice(0,380));
    if(out) await page.screenshot({path:out+"/"+engine+"-"+label+"-failure.png"}).catch(()=>{});
    process.exitCode=1;
  } finally {
    await page.close();
  }
}

try {
  for (const place of cases) await check(place);
} finally {
  await browser.close();
}
