// node scripts/check-civic-people.mjs http://localhost:3486 [--webkit] [--live]
// The default mode mocks Meta. --live only verifies the iframe request. Check posts by eye.
import { chromium, webkit } from "playwright-core";
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import council from "../src/lib/live/civic-council.json" with {type:"json"};
import leaders from "../src/lib/live/civic-leaders.json" with {type:"json"};

const base=new URL(process.argv[2]||"http://localhost:3486");
assert.ok(["localhost","127.0.0.1"].includes(base.hostname)||base.origin==="https://osan-twin.vercel.app");
const wk=process.argv.includes("--webkit"), live=process.argv.includes("--live");
const out=process.env.SHOT_DIR;
if (out) await mkdir(out,{recursive:true});
const browser=wk ? await webkit.launch() : await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
try {
  const page=await browser.newPage({viewport:{width:393,height:690},hasTouch:true,isMobile:true,
    serviceWorkers:"block",locale:"ko-KR",timezoneId:"Asia/Seoul",reducedMotion:"reduce"});
  const errors=[],requests=[],feeds=[],unexpectedMeta=[];
  let fail=false;
  page.setDefaultTimeout(17500);
  page.on("pageerror",e=>errors.push(e.message.slice(0,90)));
  page.on("request",r=>{
    const url=new URL(r.url());
    if(url.hostname.endsWith("facebook.com") && url.pathname==="/plugins/page.php")requests.push(url);
    if(url.pathname==="/api/civic-feed")feeds.push(url.search);
  });
  const plugin=/^https:\/\/www\.facebook\.com\/plugins\/page\.php\?/;
  let holdFrame;
  if(!live)await page.route(/^https?:\/\/([a-z0-9-]+\.)*(facebook\.com|facebook\.net|fbcdn\.net|instagram\.com)\//,async r=>{
    if(!plugin.test(r.request().url())){
      unexpectedMeta.push(new URL(r.request().url()).hostname);
      return r.abort();
    }
    if(holdFrame)await holdFrame;
    return r.fulfill({status:200,contentType:"text/html",body:"<p>Mock</p>"});
  });
  await page.route("**/api/civic-feed",r=>fail?r.fulfill({status:503,body:"{}"}):r.continue());
  const picker=page.locator(".civic-picker select");
  const role=t=>page.locator(".civic-roles").getByRole("button",{name:t,exact:true});
  const launch=page.locator(".civic-fb-launch > button");
  const entry=page.locator(".civic-fb-launch > :is(button,a)");
  const dialog=page.locator(".civic-facebook");
  const article=page.locator(".civic-reading article");
  const shot=async name=>{if(out && !live)await page.screenshot({path:out+"/"+name+".png",animations:"disabled"})};
  async function enter(){
    const response=page.waitForResponse(r=>r.url().endsWith("/api/civic-feed"));
    await page.goto(new URL("/#civic",base).href,{waitUntil:"domcontentloaded"});
    await picker.waitFor();
    await response;
    await page.evaluate(()=>document.querySelector("nextjs-portal")?.remove());
  }
  async function fits(){
    const bad=await page.evaluate(()=>[...document.querySelectorAll(
      ".civic-feed,.civic-fb-launch,.civic-picker,.civic-reading,.civic-facebook,.civic-reading article,.civic-roles,.civic-outlets,.civic-channels"
    )].filter(b=>b.clientWidth && b.scrollWidth>b.clientWidth+1).map(b=>b.className));
    assert.deepEqual(bad,[]);
  }
  const channels=page.locator(".civic-channels");
  const order=["인스타그램","유튜브","블로그"];
  async function profile(p) {
    const who=p.name+" "+(p.role==="시의회"?"시의원":p.role);
    assert.equal(await picker.getAttribute("aria-label"),"인물별 SNS");
    assert.equal(await picker.inputValue(),p.name);
    assert.equal(await picker.locator("option:checked").textContent(),who);
    assert.equal(await channels.count(),1);
    assert.equal(await channels.getAttribute("aria-label"),who+" 소개와 SNS");
    assert.equal(await channels.locator("header strong").textContent(),"개인 SNS");
    const ordered=order.flatMap(label=>p.channels.filter(c=>c.label===label));
    const fb=p.channels.find(c=>c.label==="페이스북");
    assert.ok(fb);
    assert.equal(ordered.length,p.channels.length-1);
    assert.equal(await channels.locator(".civic-outlets").count(),Number(ordered.length>0));
    const label=p.role==="시의회"?"공식 소개·활동사진":"공식 소개";
    const expected=[{label,url:p.profile},...ordered].map(c=>[who+" "+c.label,c.url]);
    const links=channels.locator("header a, .civic-outlets a");
    assert.equal(await entry.count(),1);
    assert.equal(await entry.locator("strong").innerText(),"페이스북 글·사진");
    assert.equal(await entry.getAttribute("aria-describedby"),"civic-meta-notice");
    assert.equal(await channels.locator("#civic-meta-notice a").getAttribute("href"),"/sources#facebook");
    assert.equal(await channels.locator('a[href^="https://www.facebook.com/"]').count(),Number(!fb.timeline));
    assert.ok(await entry.evaluate(a=>a.offsetHeight>=44&&a.offsetWidth>=44));
    if(fb.timeline){
      assert.equal(await entry.getAttribute("aria-haspopup"),"dialog");
      assert.match(await entry.innerText(),/여기서 보기/);
    }else{
      assert.equal(await entry.getAttribute("href"),fb.url);
      assert.equal(await entry.getAttribute("target"),"_blank");
      assert.match(await entry.getAttribute("rel"),/noreferrer/);
      assert.match(await entry.innerText(),/페이스북에서 열기 ↗/);
      assert.match(await channels.locator("#civic-meta-notice").innerText(),/글 미리보기를 지원하지 않아요/);
    }
    assert.deepEqual(await links.evaluateAll(nodes=>nodes.map(a=>[a.getAttribute("aria-label"),a.href])),expected);
    assert.ok(await links.evaluateAll(nodes=>nodes.every(a=>a.target==="_blank"&&a.rel.includes("noreferrer")&&
      a.innerText.endsWith("↗")&&a.offsetHeight>=44&&a.offsetWidth>=44)));
    assert.equal(await page.locator(".civic-reading-title").count(),Number((await article.count())>0));
    if(await article.count()) {
      const council=p.role==="시의회";
      assert.equal(await page.locator(".civic-reading-title").textContent(),council?"오산시의회 의정 기록":"개인 게시물");
      for(const card of await article.all()){
        const href=new URL(await card.locator("a").getAttribute("href"));
        assert.equal(href.hostname==="www.osancouncil.go.kr",council);
        if(!council) {
          const blog=p.channels.find(c=>c.label==="블로그");
          assert.ok(href.href.startsWith(blog.url+"/") || (p.role==="국회의원"&&href.hostname==="www.youtube.com"));
          assert.equal(await card.locator("a").innerText(),"원문 ↗");
        }
      }
    }
  }
  await enter();
  await page.getByRole("button",{name:"주제·지역"}).tap();
  await page.getByRole("button",{name:"교통 비교"}).tap();
  const topics=page.locator(".civic-topics");
  const filter=topics.getByRole("button",{name:"교통 비교"});
  await shot("all");
  const members=[...leaders,...council];
  assert.equal(await picker.locator("option").count(),members.length+1);
  for (const p of members) {
    const n=requests.length;
    await picker.selectOption({value:p.name});
    assert.equal(await topics.count(),0);
    assert.equal(await page.locator(".civic-story").count(),0);
    const fb=p.channels.find(c=>c.label==="페이스북");
    if(p.role==="시의회"){
      assert.equal(await article.count(),2);
      assert.ok((await article.first().locator("a").getAttribute("href")).endsWith("?mem_sch="+p.profile.split("/").at(-2)));
      assert.match(await article.last().innerText(),/발의/);
    }
    if(p.name==="차지호")await article.first().waitFor();
    await fits();
    await profile(p);
    await shot(p.name);
    assert.equal(requests.length,n);
    assert.equal(await launch.count(),Number(Boolean(fb.timeline)));
    if(!fb.timeline)continue;
    // Simulate one stalled cross-origin frame, then an explicit failure.
    let release;
    if(!live && p.name==="김상미")holdFrame=new Promise(resolve=>{release=resolve});
    const opening=page.waitForRequest(plugin);
    await launch.tap();
    assert.equal((await opening).resourceType(),"document");
    await dialog.waitFor();
    const frame=dialog.locator("iframe");
    await frame.waitFor();
    assert.equal(await frame.getAttribute("referrerpolicy"),"no-referrer");
    const url=new URL(await frame.getAttribute("src"));
    assert.equal(url.origin,"https://www.facebook.com");
    assert.equal(url.searchParams.get("href"),fb.url);
    assert.equal(url.searchParams.get("tabs"),"timeline");
    const original=dialog.getByRole("link",{name:p.name+" 페이스북에서 열기 (새 창)"});
    assert.equal(await original.getAttribute("href"),fb.url);
    assert.equal(await original.getAttribute("target"),"_blank");
    assert.match(await original.getAttribute("rel"),/noreferrer/);
    if(!live){
      if(release){
        try{
          await dialog.getByText("연결이 늦어지고 있어요.",{exact:true}).waitFor();
          assert.ok(await original.isVisible());
        }finally{
          release();
          holdFrame=undefined;
        }
      }
      await dialog.getByText("글이 안 보이면",{exact:true}).waitFor();
      if(p.name==="김상미"){
        await frame.dispatchEvent("error");
        await dialog.getByRole("alert").waitFor();
        assert.equal(await frame.count(),0);
        assert.equal(await original.getAttribute("href"),fb.url);
      }
    }
    assert.equal((await page.evaluate(()=>JSON.stringify(history.state))).includes(p.name),false);
    await fits();
    await shot(p.name+"-open");
    if(p.name==="조용호"){
      await page.setViewportSize({width:393,height:713});
      await page.waitForTimeout(350);
      assert.equal(await frame.getAttribute("src"),url.href);
      await page.goBack();
      await dialog.waitFor({state:"detached"});
      await page.goForward();
      await page.waitForFunction(()=>!history.state?.osanPageViewer);
      await page.setViewportSize({width:393,height:690});
    }else{
      await dialog.getByRole("button",{name:"닫기"}).tap();
      await dialog.waitFor({state:"detached"});
      await page.waitForFunction(()=>!history.state?.osanPageViewer);
    }
    assert.equal(await picker.inputValue(),p.name);
    assert.ok(await launch.evaluate(b=>b===document.activeElement));
    assert.equal(await page.locator(".civic-frame").count(),0);
    assert.equal(new URL(page.url()).hash,"#civic");
    assert.equal(requests.length,n+1);
  }
  await page.locator(".civic-picker button").tap();
  await filter.waitFor();
  assert.equal(await filter.getAttribute("aria-pressed"),"true");
  await role("오산시장").tap();
  assert.equal(await filter.getAttribute("aria-pressed"),"true");
  await picker.selectOption("조용호");
  await launch.waitFor();
  await profile(leaders[0]);
  await role("국회의원").tap();
  await picker.selectOption("차지호");
  await launch.waitFor();
  await profile(leaders[1]);
  assert.equal(await page.locator(".civic-feed").getByText(/조용호/).count(),0);
  await role("시의회").tap();
  assert.equal(await picker.locator("option").count(),council.length+1);
  await channels.getByRole("link",{name:"오산시의회 페이스북"}).waitFor();
  await picker.selectOption({value:"조미선"});
  await profile(council.find(p=>p.name==="조미선"));
  for (const [width,height] of [[320,480],[320,568],[360,740],[393,690],[844,390],[1440,900]]){
    await page.setViewportSize({width,height});
    await role("전체").click();
    let position;
    for (const member of members) {
      await picker.selectOption(member.name);
      await fits();
      const current=await entry.evaluate(a=>[a.offsetLeft,a.offsetTop]);
      if(position)assert.deepEqual(current,position,"Facebook moved for "+member.name+" at "+width);
      position=current;
    }
    await shot("width-"+width+"-"+height);
    await picker.selectOption("");
    assert.equal(await filter.getAttribute("aria-pressed"),"true");
  }
  assert.ok(feeds.length>0 && feeds.every(r=>!r));
  assert.equal(requests.length,members.filter(p=>p.channels.some(c=>c.timeline)).length);
  await page.setViewportSize({width:393,height:690});
  fail=true;
  await page.goto("about:blank");
  await enter();
  await picker.selectOption({value:"조용호"});
  const retry=page.locator(".civic-retry button");
  await retry.waitFor();
  assert.equal(await article.count(),0);
  fail=false;
  await retry.tap();
  await page.locator(".civic-retry").waitFor({state:"detached"});
  await page.locator(".civic-reading").getByText("블로그 글을 불러오는 중이에요.").waitFor({state:"detached"});
  assert.equal(await picker.inputValue(),"조용호");
  assert.deepEqual(unexpectedMeta,[]);
  assert.deepEqual(errors,[]);
  console.log("OK",wk?"WebKit":"Chromium",members.length,"people",requests.length,live?"iframe requests (check content manually)":"mock pages");
}finally{
  await browser.close();
}
