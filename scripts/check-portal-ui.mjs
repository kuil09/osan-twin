// node scripts/check-portal-ui.mjs http://localhost:3403
import {chromium} from "playwright-core";
import {mkdir} from "node:fs/promises";
import assert from "node:assert/strict";

const base=new URL(process.argv[2]??"http://localhost:3000").origin;
const out=process.env.SHOT_DIR;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({channel:"chrome"});
try {
  for (const width of [320,390,1280]) {
    const page=await browser.newPage({viewport:{width,height:width===320?568:840},
      hasTouch:width<800,isMobile:width<800,timezoneId:"Asia/Seoul",reducedMotion:"reduce",serviceWorkers:"block"});
    const calls=[], errors=[];
    const shots=async name=>{if(out)await page.screenshot({path:out+"/"+width+"-"+name+".png",animations:"disabled"})};
    page.on("pageerror",e=>errors.push(e.message));
    page.setDefaultTimeout(10_000);
    await page.route("**/*",async r=>{
      const url=new URL(r.request().url());
      if(url.origin!==base)return r.abort();
      if(!url.pathname.startsWith("/api/") || url.pathname.startsWith("/api/data/"))return r.continue();
      if(url.pathname==="/api/municipal-documents") {
        const kind=url.searchParams.get("kind");
        calls.push(kind);
        assert.equal(url.searchParams.size,1);
        if(width===320 && kind==="minutes") return r.fulfill({status:503,json:{}});
        const manual=kind==="manual";
        const copies=manual ? [{
          title:"2026년 4분기 민원사무편람", date:"2026-12-23",department:"민원여권과",
          url:"https://www.osan.go.kr/portal/bbs/view.do?bIdx=279274&ptIdx=341&mId=0112010000",
        }] : [{
          title:"2026년 제1회 오산시 지명위원회 회의록",date:"2026-12-31",department:"토지정보과",
          url:"https://www.osan.go.kr/portal/bbs/view.do?bIdx=279417&ptIdx=169&mId=0201060000",
        }];
        if(width===1280 && !manual)copies[0].title+=" 정정";
        return r.fulfill({json:{items:[...copies,{
          title:manual?"2026년 4분기 민원사무편람 개정 공지":"2026년 제4차 지역사회보장협의체 정기회의 회의록",
          department:manual?"민원여권과":"복지정책과",date:"2026-12-24",
          url:"https://www.osan.go.kr/portal/bbs/view.do?bIdx=12&ptIdx="+(manual?"341":"169")
        }],fetchedAt:"2026-12-25T00:14:00.000Z",stale:manual}});
      }
      return r.fulfill({status:503,json:{}});
    });
    try {
      await page.goto(base+"/#site-osan-city-hall",{waitUntil:"domcontentloaded"});
      const guide=page.locator(".city-hall-guide");
      await guide.waitFor();
      assert.deepEqual(calls,[]);
      const manual=guide.locator("summary").filter({hasText:"민원 준비물과 분기별 편람"});
      const minutes=guide.locator("summary").filter({hasText:"위원회별 회의록 찾기"});
      await manual.click();
      const row=guide.getByRole("link",{name:/개정 공지/});
      await row.waitFor();
      assert.match(await row.innerText(),/2026\.12\.24 게시 · 민원여권과/);
      assert.match(await guide.innerText(),/지난 조회 자료/);
      assert.deepEqual(calls,["manual"]);
      assert.equal(await guide.locator('a[href*="bIdx=279274"]').count(),1);
      const move=guide.locator("summary").filter({hasText:"전입신고"});
      await move.click();
      const pages=guide.locator(".manual-pages").first();
      assert.match(await pages.innerText(),/PDF 112쪽.*110쪽[\s\S]*PDF 113쪽.*111쪽/);
      await pages.scrollIntoViewIfNeeded();
      await shots("address");
      await move.click();
      await row.scrollIntoViewIfNeeded();
      await shots("manual");
      await manual.click();
      await manual.click();
      await row.waitFor();
      await manual.click();
      await minutes.click();
      if(width===320){
        await guide.getByText(/아래 시청 게시판에서 위원회별 원문/).waitFor();
        assert.ok(await guide.locator('a[href*="list.do"][href*="ptIdx=169"]').isVisible());
      } else {
        await guide.getByRole("link",{name:/정기회의 회의록/}).waitFor();
      }
      assert.equal(await guide.locator('a[href*="bIdx=279417"]').count(),1);
      const place=guide.locator("summary").filter({hasText:"교차로 이름"});
      if(width===1280) {
        assert.equal(await place.count(),0);
        assert.match(await guide.innerText(),/지명위원회 회의록 정정/);
      } else {
        await place.click();
        await guide.getByText(/남촌대교/).waitFor();
        await place.click();
      }
      const tax=guide.locator("summary").filter({hasText:"지방세 이의신청"});
      await tax.click();
      const notice=guide.getByText(/개별 결정 통지서/);
      await notice.waitFor();
      await notice.scrollIntoViewIfNeeded();
      assert.equal(await guide.locator('a[href*="bIdx=279400"]').count(),1);
      await shots("minutes");
      assert.ok(await guide.evaluate(node=>node.scrollWidth<=node.clientWidth+1));
      assert.deepEqual(calls,["manual","minutes"]);
      assert.deepEqual(errors,[]);
      console.log(width,"오산시청 공유 링크, 명시적 선택, 공지 게시일·기존본·오류 대체 경로 OK");
    } catch(err) { await shots("error"); throw err; }
    finally {await page.close()}
  }
}finally{await browser.close()}
