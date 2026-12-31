// node scripts/check-apt-navigation.mjs http://localhost:3000
import assert from "node:assert/strict";
import { chromium } from "playwright-core";
import { mkdir,readFile } from "node:fs/promises";
const base=new URL(process.argv[2]??"http://localhost:3000").origin;
const out=process.env.SHOT_DIR;
if(out)await mkdir(out,{recursive:true});
const {complexes}=JSON.parse(await readFile(new URL("../data/apt_profiles.json",import.meta.url),"utf8"));
const browser=await chromium.launch({channel:"chrome"});
const cases=[
  ["오산세교2 7단지","도로명주소로 확인"],
  ["오산세교 하우스토리더센트럴","단지 내 지하주차장 충전소 위치"],
  ["동부삼환","동부 · 삼환"],
  ["청구","원동 청구"],
  ["대우(1,2차)","수청동 대우"],
  ["오산센트럴푸르지오","부산동"],
  ["세마역트루엘더퍼스트","수목원로 615"],
  ["오산청학행복주택","단지 내 관리동 위치"]
];
try{
  for(const width of [320,390,1280]){
    const page=await browser.newPage({viewport:{width,height:width===320?568:850},hasTouch:width<800,isMobile:width<800,
      timezoneId:"Asia/Seoul",serviceWorkers:"block",reducedMotion:"reduce"});
    const errors=[],requests=[];
    page.on("pageerror",e=>errors.push(e.message));
    page.on("request",r=>{if(new URL(r.url()).pathname.startsWith("/apt/"))requests.push(r.url())});
    const shot=async suffix=>{if(out)await page.screenshot({path:out+"/"+width+"-"+suffix+".png",animations:"disabled"})};
    const visible=async selector=>page.waitForFunction(selector=>{
      const b=document.querySelector(selector)?.getBoundingClientRect();
      return b&&b.top>=0&&b.top<innerHeight*.65;
    },selector,{timeout:3500});
    const fit=async()=>assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
    page.setDefaultTimeout(9000);
    try{
      await page.goto(base+"/apt",{waitUntil:"load"});
      await page.locator("#districts").waitFor();
      assert.equal(await page.locator(".apt-group li a").count(),110);
      assert.equal(await page.locator("#districts a").count(),8);
      await fit();
      await shot("list");
      assert.deepEqual(requests,[]);
      for(const [index,[name,expected]] of cases.entries()){
        const item=complexes.find(r=>r.name===name);
        assert.ok(item,name);
        const dong=item.haengjeong_dong;
        const selector="#"+dong+" h2";
        await page.locator("#districts").getByText(dong,{exact:true}).click();
        await visible(selector);
        await page.locator("#"+dong+" li").getByText(name,{exact:true}).click();
        await page.locator(".apt-nearby").waitFor();
        assert.equal(await page.locator("h1").innerText(),name);
        const content=await page.locator("main").innerText();
        assert.ok(content.includes(item.address),name);
        assert.ok(content.includes(expected),name+" "+expected);
        assert.doesNotMatch(content,/NaN|undefined|수수료|유료 순위|미확인/);
        assert.equal(await page.locator(".apt-nearby li").count(),5);
        assert.ok(content.includes(item.approval_date.replaceAll("-",".")));
        assert.equal(await page.locator(".apt-trades a").getAttribute("href"),"https://rt.molit.go.kr/pt/gis/gis.do");
        if(item.residential_roads){
          await page.locator("summary").click();
          for(const road of item.residential_roads)assert.ok((await page.locator("details").innerText()).includes(road));
        }
        await fit();
        if(index<3)await shot(String(index));
        if(!index){
          await page.locator('a[href="/sources#apartments"]').click();
          await visible("#apartments h2");
          await shot("sources");
          await page.goBack();
          await page.locator(".apt-nearby").waitFor();
        }
        await page.getByText("‹ "+dong+" 단지 목록",{exact:true}).click();
        await visible(selector);
        assert.equal(decodeURIComponent(new URL(page.url()).hash),"#"+dong);
        await page.locator(selector+" a").click();
        await visible("#districts");
      }
      assert.deepEqual(errors,[]);
      console.log(width,"110개 단지, 8개 동, 선별 상세 8곳, 자료 기준과 복귀 검증");
    } catch(error) {
      console.log(width,decodeURIComponent(page.url()),await page.evaluate(()=>window.scrollY),errors);
      await shot("failure");throw error;
    } finally {await page.close()}
  }
}finally{await browser.close()}
