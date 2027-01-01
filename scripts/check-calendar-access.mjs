// node scripts/check-calendar-access.mjs http://localhost:3397
import { chromium } from "playwright-core";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";

const base=new URL(process.argv[2]??"http://localhost:3000").origin;
const out=process.env.SHOT_DIR;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try {
  for (const width of [320,390,1280]) {
    const page=await browser.newPage({viewport:{width,height:width<350?568:width<800?844:850},
      hasTouch:width<800,isMobile:width<800,timezoneId:"Asia/Seoul",reducedMotion:"reduce",serviceWorkers:"block"});
    const calls=[], errors=[];
    const shots=async name=>{if(out)await page.screenshot({path:out+"/"+width+"-"+name+".png",animations:"disabled"})};
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(11000);
    await page.clock.install({time:new Date("2026-12-31T10:04:00+09:00")});
    const retry=width===320;
    await page.route("**/*",async r=>{
      const url=new URL(r.request().url());
      if(url.origin!==base)return r.abort();
      if(!url.pathname.startsWith("/api/") || url.pathname.startsWith("/api/data/"))return r.continue();
      calls.push(url.pathname);
      if(url.pathname==="/api/calendar") {
        assert.equal(url.search,"");
        if(retry&&calls.filter(p=>p==="/api/calendar").length===1)return r.fulfill({status:503,json:{}});
        return r.continue();
      }
      if(url.pathname==="/api/nearby")return r.continue();
      if(url.pathname==="/api/osan-notices")return r.fulfill({json:{source:"오산시청",items:[
        {title:"공용 버스 중복",department:"교통",date:"2026-12-31",url:"https://www.osan.go.kr/portal/bbs/view.do?bIdx=279370"},
        {title:"시청 고유 공지",department:"시청",date:"2026-12-30",url:"https://www.osan.go.kr/portal/bbs/view.do?bIdx=210001"},
      ]}});
      return r.fulfill({status:503,json:{}});
    });
    const panel=page.locator(".detail-sheet");
    const press=name=>page.getByRole("button",{name,exact:true}).first().click();
    try {
      await page.goto(base+"/#calendar",{waitUntil:"domcontentloaded"});
      if(retry)await press("다시 시도");
      await panel.locator(".cal-selected").waitFor();
      await shots("direct");
      assert.equal(calls.includes("/api/nearby"),false);
      assert.equal(await page.evaluate(()=>localStorage.getItem("osan-home")),null);
      assert.doesNotMatch(await panel.innerText(),/집에서 직선/);
      await press("다음 달");
      await press("장기 행사");
      const centers=panel.getByRole("group",{name:"주민자치센터 문화강좌 · 2027년 1기"});
      await centers.waitFor();
      assert.equal(await centers.getByRole("button").count(),7);
      assert.equal(await centers.locator(".cal-line").count(),1);
      await centers.scrollIntoViewIfNeeded();
      await shots("centers");
      for(const [dong,rows,number] of [["대원1동",25,"6248"],["대원2동",8,"6871"],["신장1동",5,"6308"],
        ["남촌동",17,"6555"],["세마동",18,"6338"],["초평동",18,"6368"],["중앙동",12,"6218"]]){
        const entry=centers.getByRole("button",{name:dong+" 문화강좌 시간표"});
        await entry.click();
        const list=panel.getByRole("region",{name:"강좌 시간표"});
        await list.waitFor();
        assert.equal(await list.locator("li").count(),rows);
        assert.equal(await panel.locator('a[href="tel:031-8036-'+number+'"]').count(),1);
        assert.equal(await panel.getByRole("link",{name:/전체 강좌 공고/}).count(),1);
        assert.equal(await panel.evaluate(el=>el.scrollWidth>el.clientWidth+1),false);
        assert.doesNotMatch(await panel.innerText(),/신청 시작 저장|마감일 저장|미확인/);
        if(dong==="남촌동"){
          const hotline=list.getByRole("link",{name:"통기타 수업 문의 031-8036-6278"});
          assert.equal(await hotline.getAttribute("href"),"tel:031-8036-6278");
          assert.equal(await panel.getByRole("link",{name:"모집공고 문의 031-8036-6555"}).count(),1);
          await list.getByRole("button",{name:"월",exact:true}).click();
          assert.equal(await hotline.count(),0);
          await list.getByRole("button",{name:"화",exact:true}).click();
          await hotline.waitFor();
          await hotline.evaluate(a=>a.scrollIntoView({block:"center"}));
          await shots("namchon");
        }
        if(dong==="대원1동"){
          await list.getByRole("button",{name:"목",exact:true}).click();
          const music=list.locator("li").filter({hasText:"하모니카"});
          assert.match(await music.innerText(),/목 13:00–15:00/);
          assert.doesNotMatch(await music.innerText(),/화 10:00/);
          await music.scrollIntoViewIfNeeded();
          await shots("classes");
        }
        if(dong==="대원2동"){
          assert.match(await list.innerText(),/복된우리교회/);
          assert.match(await list.innerText(),/벧엘교회/);
          await shots("daewon2");
        }
        if(dong==="중앙동"){
          await list.getByRole("button",{name:"목",exact:true}).click();
          assert.equal(await list.locator("li").count(),6);
          const tai=list.locator("li").filter({hasText:"태극권"});
          assert.match(await tai.innerText(),/목 11:00–13:00/);
          assert.doesNotMatch(await tai.innerText(),/금 13:00/);
          const folk=list.locator("li").filter({hasText:"경기민요"});
          assert.match(await folk.innerText(),/4월 29일/);
        }
        if(dong==="신장1동"){
          assert.match(await list.innerText(),/1월 6일 – 4월 23일/);
          await shots("sample");
        }
        await page.goBack();
        await entry.waitFor();
        await page.waitForFunction(d=>document.activeElement?.textContent?.includes(d),dong);
      }
      assert.equal(page.url(),base+"/#calendar/periods/2027-01");
      await press("공지·소식");
      assert.equal(page.url(),base+"/#calendar/notices");
      const facility=panel.locator(".facility-bulletins");
      await facility.locator("summary").click();
      assert.ok(await facility.locator("a").count()>0);
      assert.equal(await facility.locator('a[href*="postIdx=568181"], a[href*="postIdx=566667"]').count(),0);
      assert.equal(await facility.locator("a").evaluateAll(links=>new Set(links.map(l=>l.href)).size),await facility.locator("a").count());
      await shots("bulletins");
      await facility.locator("summary").click();
      await panel.locator("summary").filter({hasText:"오산시청 공식 공지"}).click();
      await panel.getByText(/시청 고유 공지/).waitFor();
      assert.doesNotMatch(await panel.innerText(),/공용 버스 중복/);
      await press("일정 달력");
      await press("공지·소식");
      assert.equal(page.url(),base+"/#calendar/notices");
      await panel.locator("summary").filter({hasText:"오산시청 공식 공지"}).waitFor();
      assert.equal(calls.filter(p=>p==="/api/osan-notices").length,1);
      assert.equal(calls.filter(p=>p==="/api/calendar").length,retry?2:1);
      assert.equal(calls.includes("/api/nearby"),false);
      await panel.locator(".sheet-close").click();
      const open=page.locator(".register-actions .calendar-open");
      await open.waitFor();
      await page.locator(".register-sheet .home-save:enabled").waitFor();
      await page.waitForTimeout(350);
      assert.equal(calls.includes("/api/nearby"),false,"No draft coordinates on calendar close");
      await shots("start");
      const box=await open.boundingBox();
      assert.ok(box && box.y>=0 && box.y+box.height<=page.viewportSize().height,"Calendar off-screen");
      assert.ok(await page.locator(".register-sheet").evaluate(e=>e.scrollWidth<=e.clientWidth+1));
      await open.click();
      await panel.locator(".cal-selected").waitFor();
      assert.equal(calls.filter(p=>p==="/api/calendar").length,retry?2:1);
      await page.goBack();
      await open.waitFor();
      assert.equal(await page.evaluate(()=>localStorage.getItem("osan-home")),null);
      if(width===390) {
        for(const [path,view] of [["periods","장기 행사"],["notices","공지·소식"]]) {
          const requests=calls.filter(r=>r==="/api/nearby").length;
          // A fresh load must remain usable without location permission.
          await page.goto(base+"/#calendar/"+path,{waitUntil:"domcontentloaded"});
          await page.reload({waitUntil:"domcontentloaded"});
          await panel.locator(view==="장기 행사"?".cal-periods":".cal-notices").first().waitFor();
          assert.equal(await panel.getByRole("button",{name:view,exact:true}).getAttribute("aria-pressed"),"true");
          assert.equal(page.url(),base+"/#calendar/"+path);
          assert.equal(requests,calls.filter(r=>r==="/api/nearby").length);
          await press("일정 달력");
          await panel.locator(".cal-selected").waitFor();
          assert.equal(page.url(),base+"/#calendar");
          await page.goBack();
          await open.waitFor();
        }
      }
      assert.deepEqual(errors,[]);
      console.log(width,"집 미등록 · 좌표 없는 달력 링크 · 일정/소식/시설 · API 재사용 및 복귀 OK");
    } catch(err) {
      await shots("failed");
      console.error(calls,errors,(await page.locator("body").innerText()).slice(-520));
      throw err;
    } finally { await page.close(); }
  }
} finally { await browser.close(); }
