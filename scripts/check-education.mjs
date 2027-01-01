// node scripts/check-education.mjs http://localhost:3000 [--webkit] [--require-api]
import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import { chromium, webkit } from "playwright-core";

const args=process.argv.slice(2);
const base=new URL(args[0] ?? "http://localhost:3000");
assert.ok(["localhost","127.0.0.1"].includes(base.hostname) || base.origin==="https://osan-twin.vercel.app");
const out=process.env.SHOT_DIR;
if(out)await mkdir(out,{recursive:true});
const browser=args.includes("--webkit") ? await webkit.launch() :
  await chromium.launch({channel:"chrome",args:["--enable-unsafe-swiftshader"]});
const now=new Date().getTime()+9*3600_000;
const plus=(iso,n)=>new Date(Date.parse(iso)+86400000*n).toISOString().slice(0,10);
const today=new Date(now).toISOString().slice(0,10);
const monday=plus(today,1-(new Date(today).getUTCDay()||7));
const feeds=new Map([["school-calendar",["school"]],["school-meals",["date","school"]],
  ["school-classes",["school","week"]],["academies",[]]]);
try{
  for(const width of [390,320,1280]){
    const live=width===390;
    const page=await browser.newPage({viewport:{width,height:width===320?690:844},hasTouch:true,
      locale:"ko-KR",timezoneId:"America/Los_Angeles",reducedMotion:"reduce",serviceWorkers:"block"});
    page.setDefaultTimeout(22000);
    const errors=[],calls=[];
    let fail=width===320, partial=width===320;
    page.on("pageerror",e=>errors.push(e.message));
    await page.route("**/*",route=>{
      const u=new URL(route.request().url());
      if(u.origin!==base.origin && u.protocol==="https:") {
        if (u.hostname.endsWith("neis.go.kr") || u.hostname==="openapi.gg.go.kr") errors.push("direct provider request");
        return route.abort();
      }
      const key=u.pathname.split("/").at(-1);
      if (!feeds.has(key)) return route.continue();
      assert.deepEqual([...u.searchParams.keys()].sort(),feeds.get(key));
      assert.equal(route.request().method(),"GET");
      calls.push(key);
      if(live || key==="academies")return route.continue();
      const week=Number(u.searchParams.get("week"));
      if(key==="school-calendar") {
        if(fail){fail=false;return route.fulfill({status:503,json:{}});}
        return route.fulfill({json:{source:"neis",from:today,to:plus(today,60),items:[
          {title:"학년별 진로 체험",start:today,end:today,grades:[1,2]},
          {title:"겨울방학",start:plus(today,1),end:plus(today,18),grades:[]},
        ]}});
      }
      if(key==="school-classes"){
        const from=plus(monday,week*7);
        const classes=partial? null : [];
        partial=false;
        const year=Number(from.slice(0,4))-Number(from.slice(5,7)<"03");
        return route.fulfill({json:{source:"neis",from,to:plus(from,6),classes,majors:["소프트웨어개발과"],
          timetables:week && width!==320 ? [] : ["1","2"].map((className,i)=>({className,year,grade:"1",track:"공업계",major:"소프트웨어개발과",
            periods:week ? [{date:from,period:1,subject:null}] : [
              {date:today,period:1,subject:i?"수학":"프로그래밍"},{date:today,period:2,subject:"국어"},
              {date:today,period:3,subject:"졸업식"}]}))}});
      }
      const date=u.searchParams.get("date");
      return route.fulfill({json:{date,source:"neis",next:[],today:[{date,kind:"중식",dishes:["수수밥","감자국 (5.6.)"],kcal:781.4,
        nutrients:[{label:"탄수화물(g)",value:"102.4"}],origins:[{label:"쇠고기(종류)",value:"국내산(한우)"}]}]}});
    });
    const shot=async(name,el)=>{
      assert.deepEqual(await el.evaluate(e=>[e,...e.querySelectorAll("button,a,dl,dd,section,summary")].filter(n=>
        n.clientWidth && n.scrollWidth>n.clientWidth+2).map(n=>n.tagName+" "+n.className)),[]);
      if(out)await page.screenshot({path:out+"/"+width+"-"+name+".png",animations:"disabled"});
    };
    const click=(parent,name)=>parent.getByRole("button",{name,exact:true}).click();
    if(width===320) {
      await page.addInitScript(()=>localStorage.setItem("osan-home",JSON.stringify({
        name:"공개 위치",lat:37.1883005,lon:127.0408253,dong:"세마동",address:"독산성로 419",
      })));
      await page.goto(base.origin,{waitUntil:"domcontentloaded"});
      await click(page.locator("nav.home-dock"),"생활편의");
      await page.getByRole("button",{name:/학교 급식·학사일정·시간표/}).click();
    } else await page.goto(base.origin+"/#schools",{waitUntil:"domcontentloaded"});
    const schools=page.getByRole("region",{name:"오산 학교"});
    await schools.getByText(/50곳/).waitFor();
    assert.equal(calls.length,0);
    if(width===320)await schools.getByText(/집에서 가까운 순/).waitFor();
    await click(schools,"고등학교");
    await schools.getByText(/10곳/).waitFor();
    await shot("schools",schools);
    const meal=page.waitForResponse(r=>r.url().includes("/api/school-meals?"));
    const selected="경기오산소프트웨어고등학교";
    await schools.getByRole("button",{name:new RegExp(selected)}).click();
    const detail=page.locator(".civic-place");
    const profile=detail.getByRole("region",{name:selected+" 학교 정보"});
    const meals=await meal;
    assert.equal(meals.status(),200);
    if(live && args.includes("--require-api"))assert.equal((await meals.json()).source,"neis");
    await profile.locator('a[href^="tel:"]').waitFor();
    await profile.getByRole("link",{name:/주간/}).waitFor();
    if(!live) {
      await profile.getByText("영양 정보",{exact:true}).click();
      await profile.getByText("102.4").waitFor();
      await profile.getByText("식재료 원산지",{exact:true}).click();
      await profile.getByText("국내산(한우)").waitFor();
    }
    await shot("meal",detail);
    const calendar=page.waitForResponse(r=>r.url().includes("/api/school-calendar?"));
    await click(profile,"학사일정");
    const schedule=profile.getByRole("region",{name:selected+" 학사일정"});
    const response=await calendar;
    if (live && args.includes("--require-api")){
      assert.equal(response.status(),200);
      assert.equal((await response.json()).source,"neis");
    }
    if(width===320)await click(schedule,"다시 시도");
    if(!live)await schedule.getByText("학년별 진로 체험").waitFor();
    await schedule.locator("time").first().waitFor({timeout:live&&!args.includes("--require-api")?1500:16000})
      .catch(e=>{if(!live||args.includes("--require-api"))throw e;});
    await shot("calendar",schedule);
    const cls=page.waitForResponse(r=>r.url().includes("/api/school-classes?"));
    await click(profile,"시간표");
    const timetable=profile.getByRole("region",{name:selected+" 시간표"});
    const tables=await cls;
    if(live && args.includes("--require-api")){
      assert.equal(tables.status(),200);
      const payload=await tables.json();
      assert.equal(payload.source,"neis");
      assert.ok(payload.classes?.length);
      assert.ok(Array.isArray(payload.timetables));
    }
    if(!live){
      await timetable.getByText("프로그래밍",{exact:true}).waitFor();
      if(width===320){
        await timetable.getByText(/학급 현황을 불러오지 못했어요/).waitFor();
        await click(timetable,"다시 시도");
        await timetable.getByText("프로그래밍",{exact:true}).waitFor();
        assert.equal(calls.filter(key=>key==="school-classes").length,2);
      }
      await timetable.getByText("학사일정 · 졸업식",{exact:true}).waitFor();
      assert.equal(await timetable.getByText("3교시",{exact:true}).count(),0);
      await timetable.getByLabel("학급",{exact:true}).selectOption({index:1});
      await timetable.getByText("수학",{exact:true}).waitFor();
    }
    await timetable.getByText("시간표를 불러오고 있어요.").waitFor({state:"hidden"});
    await shot("lessons",timetable);
    await timetable.getByRole("button",{name:/다음 주/}).click();
    if(width===320){
      await timetable.getByText(/모든 학급에 교시만/).waitFor();
      assert.equal(await timetable.getByLabel("학급",{exact:true}).count(),0);
    }else if(!live)await timetable.getByText(/다음 주 시간표가 아직/).waitFor();
    else await timetable.getByText("시간표를 불러오고 있어요.").waitFor({state:"hidden"});
    await timetable.getByText(/학년도 시간표 강의실/).click();
    await timetable.getByRole("group",{name:"강의실 학기"}).waitFor();
    await shot("room",timetable);
    await page.locator(".sheet-back").first().click();
    await schools.getByText(/10곳/).waitFor();
    await click(schools,"중학교");
    await schools.getByRole("button",{name:/^오산중학교/}).click();
    await detail.getByRole("region",{name:"오산중학교 급식"}).waitFor();
    assert.equal(await detail.getByRole("region",{name:"오산고등학교 급식"}).count(),0);
    await detail.getByRole("button",{name:"오산중학교 우리집에 고정"}).click();
    await detail.getByRole("button",{name:"오산중학교 고정 해제"}).waitFor();
    await page.locator(".sheet-back").first().click();
    await click(schools,"대학교");
    await schools.getByRole("button",{name:/^한신대학교/}).click();
    await detail.getByRole("link",{name:/학사일정/}).waitFor();
    assert.equal(await detail.getByRole("button",{name:"급식",exact:true}).count(),0);
    await page.locator(".sheet-back").first().click();
    const ace=page.waitForResponse(r=>r.url()===base.origin+"/api/academies");
    await schools.getByRole("button",{name:/학원·교습소/}).click();
    const academy=page.getByRole("region",{name:"오산 학원·교습소"});
    const reg=await ace;
    assert.equal(reg.status(),200);
    const payload=await reg.json();
    if(args.includes("--require-api"))assert.equal(payload.stale,false);
    assert.ok(payload.items.length>300);
    assert.doesNotMatch(JSON.stringify(payload),/010-\d{3,4}-\d{4}|ACA_ASNUM|KEY=/);
    await academy.getByRole("checkbox").check();
    const records=payload.items.filter(item=>item.fees?.length);
    const shown=academy.getByRole("status");
    assert.equal(await shown.innerText(),records.length+"곳");
    await academy.locator("summary").first().click();
    await academy.getByText("교육청 공개 교습비",{exact:true}).first().waitFor();
    await shot("fees",academy);
    await academy.getByLabel("기관 유형").selectOption({label:"교습소"});
    const count=records.filter(item=>item.kind==="교습소").length;
    assert.equal(await shown.innerText(),count+"곳");
    await click(academy,"초기화");
    await academy.getByLabel("동네",{exact:true}).selectOption({label:"궐동"});
    assert.equal(await shown.innerText(),payload.items.filter(item=>item.dong==="궐동").length+"곳");
    assert.equal(calls.filter(k=>k==="academies").length,1);
    await page.locator(".saved-shortcut").click();
    const pinned=page.locator(".pin-school");
    await pinned.getByRole("region",{name:"오산중학교 급식"}).waitFor();
    assert.equal(await pinned.getByRole("region",{name:"오산고등학교 급식"}).count(),0);
    await pinned.locator(".pin-open").click();
    await detail.getByRole("region",{name:"오산중학교 급식"}).waitFor();
    await detail.getByRole("button",{name:"오산중학교 고정 해제"}).click();
    await detail.getByRole("button",{name:"오산중학교 우리집에 고정"}).waitFor();
    assert.deepEqual(errors,[]);
    console.log(width,live?"서버 응답":"학교 모의 자료","학교·과정·학기 전환, 복귀, 대학, 학원·교습비",payload.items.length,"OK");
    await page.close();
  }
} finally { await browser.close(); }
