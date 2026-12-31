// node scripts/check-calendar-ui.mjs http://localhost:3000
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdir, readFile } from "node:fs/promises";
const base=new URL(process.argv[2] ?? "http://localhost:3000").origin;
const out=process.env.SHOT_DIR;
if(out) await mkdir(out,{recursive:true});
const widths=(process.env.WIDTHS || "390,320,1280").split(",").map(Number);
const fixture=async url=>JSON.parse(await readFile(new URL(url,import.meta.url),"utf8"));
const local_events=[
  ...(await fixture("../data/local_events.json")).items,
  ...await fixture("../src/lib/live/verified-notices.json"),
].map(e=>({...e,kind:"event",positions:[],dong:e.dong||"",place:e.place||"",address:"",phone:""}));
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try {
  for(const width of widths){
    const height=width<350?568:width>800?900:844;
    const page=await browser.newPage({viewport:{width,height},timezoneId:width===320?"America/Los_Angeles":"Asia/Seoul",
      hasTouch:width<800,isMobile:width<800,reducedMotion:"reduce",serviceWorkers:"block"});
    const errors=[];const calls=[];
    page.setDefaultTimeout(10000);
    page.on("pageerror",e=>errors.push(e.message));
    await page.clock.setFixedTime(new Date("2026-12-31T10:20:00+09:00"));
    await page.addInitScript(()=>localStorage.setItem("osan-home",JSON.stringify({
      name:"우리집",lat:37.159429,lon:127.076737,dong:"중앙동",address:"경기도 오산시"
    })));
    await page.route("**/*",async r=>{
      const u=new URL(r.request().url());
      if(u.origin!==base) return r.abort();
      if(!u.pathname.startsWith("/api/") || u.pathname.startsWith("/api/data/")) return r.continue();
      calls.push(u.pathname);
      if(u.pathname==="/api/nearby") return r.fulfill({json:{
        places:[],open_places:[],life_places:[],events:[],local_events,changes:[],life:null,checked_at:"2026-12-31T10:00:00+09:00",
      }});
      if(u.pathname==="/api/osan-notices")return r.fulfill({json:{items:[],source:"오산시청"}});
      return r.fulfill({status:503,json:{}});
    });
    const panel=page.locator(".calendar-sheet");
    const control=label=>page.getByRole("button",{name:label,exact:true}).first();
    const day=d=>panel.locator('[data-day="'+d+'"]');
    const row=id=>panel.locator('[data-entry="'+id+'"]');
    const shot=async name=>{
      if(out)await page.screenshot({path:out+"/"+width+"-"+name+".png",animations:"disabled"});
      const overflow=await panel.evaluate(el=>[el,...el.querySelectorAll("button,.cal-content,.cal-grid,.calendar-switch")]
        .filter(x=>x.scrollWidth>x.clientWidth+2).map(x=>[x.className,x.scrollWidth,x.clientWidth]));
      assert.deepEqual(overflow,[]);
    };
    try {
      await page.goto(base,{waitUntil:"domcontentloaded"});
      await control("행사·공지").click();
      await day("2026-12-31").waitFor();
      assert.equal(await day("2026-12-31").getAttribute("aria-current"),"date");
      assert.ok(await day("2026-12-30").isDisabled());
      await shot("today");
      await day("2026-12-31").press("ArrowRight");
      await day("2027-01-01").waitFor();
      assert.match(await panel.locator(".cal-selected").innerText(),/신정[\s\S]*휴관/);
      assert.equal(await panel.locator('.cal-grid button').count(),31);
      assert.equal(await panel.locator('.cal-grid [aria-pressed=true]').getAttribute("data-day"),"2027-01-01");
      await day("2027-01-04").click();
      const selected=panel.locator(".cal-selected");
      assert.match(await selected.innerText(),/신청 마감[\s\S]*다자녀/);
      assert.match(await selected.innerText(),/신청 시작 10:00/);
      assert.doesNotMatch(await selected.innerText(),/중앙동 문화강좌|교실 간식|학교도서관 이용 시간/);
      await page.waitForFunction(()=> {
        const panel=document.querySelector(".calendar-sheet");
        const row=document.querySelector(".cal-selected .cal-row");
        return row && row.getBoundingClientRect().bottom <= panel.getBoundingClientRect().bottom;
      });
      const explore=selected.locator(".cal-explore");
      assert.match(await explore.getAttribute("aria-label"),/1월 4일.*장기 행사 \d+건/);
      assert.ok(await explore.evaluate(b=>{
        const rect=b.getBoundingClientRect();
        const first=document.querySelector(".cal-selected .cal-row").getBoundingClientRect();
        return b.contains(document.elementFromPoint(rect.x+rect.width/2,rect.y+rect.height/2))
          && rect.bottom<=first.top+1 && rect.height>=44;
      }));
      await shot("jan4");
      assert.equal(calls.filter(p=>p.includes("notices")).length,0);
      const quiet=panel.locator('.cal-grid button:not(:disabled)').filter({hasNot:page.locator(".cal-marks i")}).first();
      const quietDate=await quiet.getAttribute("data-day");
      await quiet.click();
      await panel.locator(".cal-explore").click();
      await page.waitForFunction(()=>document.activeElement?.textContent==="장기 행사");
      assert.equal(page.url(),base+"/#calendar/periods/"+quietDate);
      await control("일정 달력").click();
      await day("2027-01-04").click();
      await control("장기 행사").click();
      assert.equal(await row("ev-001").count(),1);
      assert.equal(await row("ev-007").count(),0);
      assert.equal(await row("ev-005").count(),0);
      await shot("periods-jan4");
      await panel.locator(".period-scope button").filter({hasText:"1월 전체"}).click();
      assert.equal(page.url(),base+"/#calendar/periods/2027-01");
      assert.equal(await row("ev-007").count(),1);
      assert.equal(await row("ev-009").count(),0);
      await shot("periods");
      await row("ev-001").scrollIntoViewIfNeeded();
      const y=await panel.evaluate(n=>n.scrollTop);
      await row("ev-001").click();
      await page.locator(".life-content").waitFor();
      await page.goBack();
      await row("ev-001").waitFor();
      assert.equal(await control("장기 행사").getAttribute("aria-pressed"),"true");
      assert.ok(await row("ev-001").evaluate(el=>el===document.activeElement));
      assert.ok(Math.abs(y-await panel.evaluate(n=>n.scrollTop))<=3);
      await control("공지·소식").click();
      await row("parking-cheonghak-564396").waitFor();
      assert.match(await panel.innerText(),/2026.12.24 게시/);
      assert.doesNotMatch(await panel.innerText(),/수요조사|간식 납품업체/);
      await shot("notices");
      await control("일정 달력").click();
      assert.equal(await day("2027-01-04").getAttribute("aria-pressed"),"true");
      await day("2027-01-29").click();
      assert.match(await selected.innerText(),/예매 마감[\s\S]*김장훈/);
      await day("2027-01-30").click();
      assert.match(await selected.innerText(),/공연[\s\S]*김장훈/);
      await selected.locator(".cal-row").filter({hasText:"김장훈"}).click();
      await page.locator(".life-content").waitFor();
      await page.locator(".sheet-back").click();
      await day("2027-01-30").waitFor();
      assert.equal(await day("2027-01-30").getAttribute("aria-pressed"),"true");
      await control("오늘").click();
      await day("2026-12-31").waitFor();
      await control("다음 달").click();
      await day("2027-01-01").waitFor();
      await control("이전 달").click();
      await day("2026-12-31").waitFor();
      // A notice can disappear while its detail is open across the end date.
      await control("다음 달").click();
      await control("장기 행사").click();
      await row("ev-001").click();
      await page.locator(".life-content").waitFor();
      await page.clock.setFixedTime(new Date("2027-04-24T09:00:00+09:00"));
      await page.locator(".sheet-back").click();
      await panel.waitFor();
      assert.equal(await row("ev-001").count(),0);
      assert.ok(await control("장기 행사").evaluate(el=>el===document.activeElement));
      assert.equal(await panel.evaluate(n=>n.scrollTop),0);
      assert.deepEqual(errors,[]);
      assert.equal(calls.filter(p=>p.includes("nearby")).length,1);
      console.log(width,"달력, 신정·마감·공연, 장기 행사, 게시 공지, 월 이동, 상세 복귀 OK");
    }catch(e){
      console.log((await page.locator(".detail-sheet").innerText({timeout:1000}).catch(()=>"")).slice(0,540),errors);
      if(out) await page.screenshot({path:out+"/"+width+"-failed.png"});
      throw e;
    }finally { await page.close(); }
  }
}finally{await browser.close()}
