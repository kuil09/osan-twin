// node scripts/check-school-meals.mjs http://localhost:3486 [--webkit]
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, webkit } from "playwright-core";
const root = new URL(process.argv[2] ?? "http://localhost:3486");
assert.ok(["localhost","127.0.0.1"].includes(root.hostname) || root.origin==="https://osan-twin.vercel.app");
const out=process.env.SHOT_DIR;
if(out)await mkdir(out,{recursive:true});
const mobile=process.argv.includes("--webkit");
const browser=mobile ? await webkit.launch() : await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const pins=["civic:school:운암초등학교","civic:school:오산고등학교 · 오산중학교"];
try {
  for(const [width,mock] of [[390,false],[320,true],[1280,true]]){
    const page=await browser.newPage({viewport:{width,height:844},timezoneId:"America/Los_Angeles",
      locale:"ko-KR",hasTouch:true,reducedMotion:"reduce",serviceWorkers:"block"});
    const errors=[],external=[],calls=[];
    page.setDefaultTimeout(25000);
    page.on("pageerror",e=>errors.push(e.message));
    await page.addInitScript(pins=>localStorage.setItem("osan-home-pins",JSON.stringify(pins)),pins);
    await page.route("**/*",r=>{
      const url=new URL(r.request().url());
      if(url.origin!==root.origin && url.protocol==="https:"){
        external.push(url.hostname);
        return r.abort();
      }
      if(url.pathname!=="/api/school-meals")return r.continue();
      const {school,date}=Object.fromEntries(url.searchParams);
      assert.deepEqual([...url.searchParams.keys()].sort(),["date","school"]);
      calls.push(school);
      if(!mock)return r.continue();
      const day=n=>new Date(Date.parse(date)+n*86400000).toISOString().slice(0,10);
      const today=school==="7679089"?[{date,kind:"중식",dishes:["시래기국 (5.6.)","김치 (9.)"]}]:[];
      const next=[{date:day(2),kind:"중식",dishes:["잡곡밥 (5.)","두부조림 (5.6.)"]}];
      return r.fulfill({json:{date,today,through:day(13),next,source:"neis"}});
    });
    const shot=async name=>{
      if(out)await page.screenshot({path:out+"/"+width+"-"+name+".png",animations:"disabled"});
      const overflow=await page.locator('.pin-sheet,.civic-place,[aria-label$=" 급식"]').evaluateAll(e=>e.filter(x=>x.scrollWidth>x.clientWidth+1).map(x=>x.className));
      assert.deepEqual(overflow,[]);
    };
    await page.goto(root.href,{waitUntil:"domcontentloaded"});
    await page.locator(`.saved-shortcut[aria-label="우리집 고정 장소 2곳"]`).click();
    const saved=page.locator(".pin-sheet");
    const school=saved.getByRole("region",{name:"운암초등학교 급식"});
    await school.getByRole("link",{name:/주간/}).waitFor();
    if(mock){
      await school.getByText("시래기국 (5.6.)",{exact:true}).waitFor();
      await school.getByRole("button",{name:/다음/}).click();
      await school.getByText("두부조림 (5.6.)",{exact:true}).waitFor();
      await school.getByText("알레르기 번호 안내",{exact:true}).click();
      assert.match(await school.innerText(),/우유/);
      await school.getByText("알레르기 번호 안내",{exact:true}).click();
    }else{
      const weekly=school.getByRole("link",{name:/주간/});
      assert.equal(new URL(await weekly.getAttribute("href")).hostname,"unam-e.goehs.kr");
    }
    await saved.locator('[aria-busy="true"]').first().waitFor({state:"hidden"});
    await shot("school-pin");
    await saved.getByRole("button",{name:"오산중학교",exact:true}).click();
    const middle=saved.getByRole("region",{name:"오산중학교 급식"});
    await middle.getByRole("link",{name:/주간/}).waitFor();
    assert.equal(new URL(await middle.getByRole("link",{name:/주간/}).getAttribute("href")).hostname,"osan-m.goehs.kr");
    if(mock){
      await middle.getByText("잡곡밥 (5.)",{exact:true}).waitFor();
      assert.match(await middle.innerText(),/다음 급식/);
    }
    await saved.locator('[data-entry="'+pins[0]+'"]').click();
    const detail=page.locator(".civic-place");
    await detail.getByRole("link",{name:/주간/}).waitFor();
    await detail.locator('[aria-busy="true"]').first().waitFor({state:"hidden"});
    assert.equal(await detail.locator("a[href*='/foodmenu/']").count(),1);
    assert.ok(!external.some(host=>/goehs\.kr|neis\.go\.kr/.test(host)));
    assert.ok(calls.includes("7679089") && calls.includes("7679132"));
    if(mock)await detail.getByText("시래기국 (5.6.)",{exact:true}).waitFor();
    await shot("school-detail");
    assert.deepEqual(errors,[]);
    console.log(width,mock?"식단·다음 급식·알레르기":"실제 급식 연결","고정·공동 주소·학교 이동 OK");
    await page.close();
  }
}finally{await browser.close()}
