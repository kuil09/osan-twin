// node scripts/check-place-videos.mjs http://localhost:3473
// --live checks only public, key-free paths. The optional player always uses
// an inert local response, never requests media or modifies production data.
import { chromium } from "playwright-core";
import { mkdir } from "node:fs/promises";
import assert from "node:assert/strict";

const root=new URL(process.argv[2]??"http://localhost:3473");
assert.ok(["localhost","127.0.0.1"].includes(root.hostname)||root.origin==="https://osan-twin.vercel.app");
const live=process.argv.includes("--live");
const out=process.env.SHOT_DIR??"/tmp/osansrc/place-videos";
await mkdir(out,{recursive:true});
const feed=await (await fetch(new URL("/api/place-videos",root))).json();
const market=feed.videos.find(row=>row.video.site==="osaek-market");
assert.ok(market && market.url==="https://www.youtube.com/watch?v=T1e8fB3jU3E");
console.log("published",feed.videos.length,"partial",feed.partial);
const widths=(process.env.WIDTHS||"390,320,1280").split(",").map(Number);
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const failures=[];
try {
  for (const width of widths) {
    const touch=width<=430;
    for(const path of (process.env.CASES|| (live?"map,links":"map,links,embed")).split(",")){
      const page=await browser.newPage({viewport:{width,height:844},hasTouch:touch,
        timezoneId:"Asia/Seoul",serviceWorkers:"block",reducedMotion:"reduce"});
      page.setDefaultTimeout(15000);
      const errors=[],reads=[],frames=[],status=[],leaks=[];
      const shot=label=>page.screenshot({path:out+"/"+width+"-"+path+"-"+label+".png",animations:"disabled"});
      const tap=button=>touch?button.tap():button.press("Enter");
      const close=()=>page.locator(".sheet-close").first().click();
      const previous=()=>page.locator(".sheet-back").first().click();
      const cards=page.locator(".video-index .video-card");
      const rows=page.locator(".video-index .video-venue");
      const card=page.locator("button.map-post.video-post");
      const noOverflow=async()=>{
        const bad=await page.evaluate(()=>Array.from(document.querySelectorAll(
          ".register-actions,.home-sheet,.video-tabs,.video-title,.video-card,.video-actions,.youtube-dialog")).filter(
            el=>el.clientWidth && el.scrollWidth>el.clientWidth+1).map(el=>el.className));
        assert.deepEqual(bad,[]);
      };
      page.on("pageerror",e=>errors.push(e.message.slice(0,160)));
      if(path==="map")await page.addInitScript(({lat,lon})=>{
        localStorage.setItem("osan-home",JSON.stringify({lat:lat+.00028,lon:lon-.00085,name:"테스트 집",dong:"중앙동",address:"경기도 오산시"}));
      },market);
      let allow=true;
      await page.route("**/*",route=>{
        const url=new URL(route.request().url());
        const p=url.pathname;
        if(url.origin!==root.origin) {
          if(url.hostname==="www.youtube-nocookie.com") {
            frames.push({url:url.href,referer:route.request().headers().referer});
            return route.fulfill({contentType:"text/html; charset=utf-8",body:"<p>외부 플레이어 대신 사용하는 테스트 화면</p>"});
          }
          if(/youtube|ytimg|googlevideo|googleapis/.test(url.hostname))leaks.push(url.hostname);
          return route.abort();
        }
        if(!p.startsWith("/api/")||p.startsWith("/api/data/")||p==="/api/bus-stops")return route.continue();
        if(p==="/api/place-videos") {
          reads.push(url.search);
          if(live)return route.continue();
          const json=structuredClone(feed);
          if(path==="embed")json.videos.forEach(v=>v.video.checkPlayer=true);
          return route.fulfill({json});
        }
        if(p==="/api/place-videos/players") {
          status.push(url.search);
          return route.fulfill({json:{ids:allow?[market.video.id]:[]}});
        }
        if(p==="/api/local-posts")return live?route.continue():route.fulfill({json:{posts:[]}});
        if(p==="/api/nearby" || p==="/api/calendar")return route.fulfill({json:{stop:null,stops:[],routes:[],places:[],open_places:[],life_places:[],events:[],local_events:[],changes:[],life:null,checked_at:new Date().toISOString()}});
        if(p==="/api/places")return route.fulfill({json:{}});
        return route.fulfill({status:503});
      });
      try {
        await page.goto(root.href+(path==="embed"?"#videos":""),{waitUntil:"domcontentloaded"});
        if(path==="map") {
          await page.locator(".home-clay-marker.home").waitFor({timeout:45000});
          if(!touch) {
            await page.mouse.move(width/2,440);
            for(let i=0;i<5;i++)await page.mouse.wheel(0,-100);
          }
          await card.waitFor();
          assert.equal(await card.getAttribute("data-post"),market.id);
          assert.equal(await page.locator(".map-post").count(),1);
          assert.match(await card.innerText(),/YouTube/);
          assert.deepEqual(await card.evaluate(button=>{
            const b=button.getBoundingClientRect();
            return [...document.querySelectorAll(".map-sign,.home-clay-marker,.home-dock,.daily-brief,.home-chip,.traffic-controls")].filter(el=>{
              const r=el.getBoundingClientRect();
              return r.width&&r.height&&r.left<b.right&&b.left<r.right&&r.top<b.bottom&&b.top<r.bottom;
            }).map(el=>el.className);
          }),[]);
          await shot("01-bubble");
          await tap(card);
          await page.locator(".local-video").waitFor();
          await noOverflow();
          await shot("02-panel");
          assert.equal(await page.locator(".local-video .youtube-watch").getAttribute("href"),market.url);
          await tap(page.getByRole("button",{name:"시설 안내 ›",exact:true}));
          await page.locator(".site-panel .video-card").first().waitFor();
          await previous();
          await tap(page.getByRole("button",{name:/다른 영상 보기/}));
          await cards.first().waitFor();
          await close();
          await page.locator(".home-dock").waitFor();
          await page.getByRole("button",{name:"지금 주변",exact:true}).click();
          await page.locator(".video-entry").click();
          await cards.first().waitFor();
          await previous();
          await page.locator(".video-entry").waitFor();
        } else if(path==="links") {
          await page.locator(".register-actions .video-open").waitFor();
          await noOverflow();
          await page.locator(".video-open").click();
          await cards.first().waitFor();
          assert.equal(new URL(page.url()).hash,"#videos");
          await noOverflow();
          await shot("01-catalog");
          for(const [tab,category] of [["장소 소개","guide"],["기록 영상","archive"],["영상 소식","report"]]) {
            await page.getByRole("button",{name:tab,exact:true}).click();
            const expected=feed.videos.filter(v=>v.video.category===category);
            assert.equal(await cards.count(),expected.length);
            const links=await page.locator(".video-index .youtube-watch").evaluateAll(list=>list.map(a=>[a.href,a.target,a.rel]));
            assert.deepEqual(links,expected.map(v=>[v.url,"_blank","noopener noreferrer"]));
            await noOverflow();
            if(category==="report")await shot("02-updates");
          }
          await page.getByRole("button",{name:"장소 소개",exact:true}).click();
          for(const label of ["오산오색시장","소리울도서관","오산 궐리사"]) {
            const b=rows.filter({hasText:label}).first();
            await b.scrollIntoViewIfNeeded();
            await b.focus();
            await tap(b);
            const detail=page.locator(".venue-videos .video-card").first();
            await detail.waitFor();
            await detail.scrollIntoViewIfNeeded();
            await noOverflow();
            if(label==="소리울도서관")await shot("03-library");
            await previous();
            await b.waitFor();
            if(!touch)assert.equal(await b.evaluate(el=>el===document.activeElement),true,"return to venue link");
          }
          await close();
          await page.locator(".register-actions .video-open").waitFor();
        } else {
          await cards.first().waitFor();
          const first=cards.first();
          const summary=first.locator("summary");
          const confirm=first.locator("button[aria-haspopup=dialog]");
          await summary.click();
          assert.equal(await page.locator("iframe").count(),0);
          assert.deepEqual(status,[]);
          await shot("01-consent");
          const dialog=page.locator("dialog.youtube-dialog");
          for(const action of ["escape","button","back"]) {
            await confirm.click();
            await dialog.waitFor();
            const player=dialog.locator("iframe");
            await player.waitFor();
            const box=await player.boundingBox();
            assert.ok(box.width>=200&&box.height>=200&&box.x>=0&&box.x+box.width<=width+1);
            assert.match(await player.getAttribute("src"),/^https:\/\/www\.youtube-nocookie\.com\/embed\/T1e8fB3jU3E\?playsinline=1$/);
            assert.equal(await player.getAttribute("referrerpolicy"),"strict-origin-when-cross-origin");
            assert.equal(await dialog.locator("a").getAttribute("href"),market.url);
            await noOverflow();
            if(action==="escape") {await shot("02-dialog");await page.keyboard.press("Escape")}
            else if(action==="button")await dialog.getByRole("button",{name:"닫기"}).click();
            else await page.goBack();
            await player.waitFor({state:"detached"});
            await page.waitForFunction(()=>!history.state?.osanVideoViewer);
            await confirm.waitFor();
            assert.equal(await confirm.evaluate(el=>el===document.activeElement),true,"return focus after player");
          }
          await page.goForward();
          await page.waitForFunction(()=>!history.state?.osanVideoViewer);
          assert.equal(await dialog.count(),0);
          assert.deepEqual(status,[""]);
          assert.equal(frames.length,3);
          assert.ok(frames.every(f=>f.referer===root.origin+"/"));
          const second=cards.nth(1);
          allow=false;
          await second.locator("summary").click();
          await second.locator("button[aria-haspopup=dialog]").click();
          await second.getByText(/위의 YouTube 링크/).waitFor();
          assert.equal(await dialog.count(),0);
        }
        assert.deepEqual(reads,[""]);
        if(path!=="embed") {assert.deepEqual(frames,[]);assert.deepEqual(status,[])}
        assert.deepEqual(leaks,[]);
        assert.deepEqual(errors,[]);
        console.log("pass",width,path);
      } catch(e) {
        failures.push([width,path,String(e.stack).slice(0,550),errors]);
        console.log("fail",failures.at(-1));
        await shot("error").catch(()=>{});
      } finally {await page.close()}
    }
  }
} finally {await browser.close()}
if(failures.length)process.exitCode=1;
