// SHOT_DIR=/tmp/... node scripts/check-usage-dashboard.mjs [--webkit]
// Synthetic aggregates only. The dashboard must work without an origin or network.
import assert from "node:assert/strict";
import { mkdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { chromium, webkit } from "playwright-core";

const engine = process.argv.includes("--webkit") ? "webkit" : "chrome";
const dir = process.env.SHOT_DIR;
if (dir) await mkdir(dir, {recursive:true});
const template = await readFile(new URL("../tools/usage/dashboard.html",import.meta.url),"utf8");
const logo = await readFile(new URL("../public/clay/osan-twin.png",import.meta.url),"base64");
for (const token of ["@@CLAY@@","@@DATA@@"]) assert.equal(template.split(token).length,2);
assert.ok(template.includes("const data=@@DATA@@;"));
assert.ok(template.includes("default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:"));

const today="2027-01-02", generatedAt="2027-01-02T03:18:00Z";
const date=ago=>new Date(Date.parse(today+"T00:00:00Z")-ago*86400000).toISOString().slice(0,10);
const row=(ago,feature,total)=>({day:date(ago),feature,total});
const totals = {
  map:128,bus:237,traffic:145,news:189,today:109,apply:87,changes:62,cameras:51,station:143,
  officials:14,pay:34,jobs:63,services:72,benefits:49,schools:94,rentals:31,videos:28,pins:57,
  day_first:185,day_back:215,view2:600,sec10:495,sec60:240,
  from_direct:257,from_social:105,from_search:162,from_share:41,from_other:17,from_self:18,
  share_open:94,share_used:54,route_open:115,route_go:81,
};
const daily=[124,169,141,187,213,178,86], rows=[];
let running=0;
daily.forEach((views,i)=>{
  rows.push(row(6-i,"pageview",views));
  const split=(value,n)=>Math.floor(n*value/1098);
  for(const [key,n] of Object.entries(totals)) rows.push(row(6-i,key,split(running+views,n)-split(running,n)));
  running+=views;
});
for(let i=7;i<90;i++) rows.push(row(i,"pageview",100+(7*i)%109));
// Synthetic report dates straddle a KST midnight and a year boundary.
const asOf=Date.parse(generatedAt),minute=60000;
const items=[
  ["catalog","공공데이터 32종","정기 점검","attention","배포 파일 변경","변경된 자료의 제공 항목과 기준일을 검토하세요.",32],
  ["jobs","잡아바 채용","생활 정보","ok","수집 완료","현재 접수 기간에 해당하는 채용 공고입니다.",1127],
  ["academies","학원·교습소","생활 정보","error","갱신 실패","새 자료를 받지 못해 직전에 저장한 자료를 유지했습니다.",562],
  ["roads","도로 소통","교통","waiting","다음 조회 대기","최근 10분 이내에 관측된 도로가 없습니다.",null],
  ["closures","마트 휴점표","수동 검토","attention","공식 공지 확인","다음 달 휴점 안내를 점포별로 대조하세요.",4],
  ["events","도로 돌발 상황","교통","ok","정상","접수된 돌발 상황이 없습니다.",0],
  ["stops","버스 정류장","교통","ok","목록 갱신","정류장별 운행 노선을 반영했습니다.",741],
  ["meals","학교 급식","생활 정보","ok","수집 완료","다음 주 식단까지 제공합니다.",27],
  ["weather","기상 관측","생활 정보","waiting","발표 대기","새 관측이 발표되면 갱신합니다.",null],
  ["shelters","대피소 설치 목록","정기 점검","ok","변경 없음","배포본과 같은 자료입니다.",71],
  ["kiosks","무인민원발급기","정기 점검","ok","변경 없음","기기별 이용시간을 확인했습니다.",21],
  ["rail","오산역 열차 시간표","수동 검토","ok","정상","운행일 변경 여부를 확인했습니다.",10],
].map(([id,name,group,state,status,detail,count])=>({
  id,name,group,state,status,detail,count,successAt:id==="academies"?Date.UTC(2026,11,31,14,59):id==="roads"?null:asOf-minute*8,
  attemptedAt:state==="error"?asOf-minute*2:asOf-minute*8,
  observedAt:id==="weather"?asOf-minute*18:null,
  retryAt:state==="waiting"?asOf+minute*30:null,
}));
const budgets=[
  ["버스 도착",48,850,"일"],["차량 위치",78,850,"일"],["대기질",123,1000,"일"],
  ["도로 소통",79,900,"월"],["도로 돌발 상황",60,900,"월"],
  ["국토부 버스 위치",67,500,"일"],["국토부 버스 노선",21,500,"일"],["교통 CCTV 목록",20,900,"월"],
  ["기상청 실황",35,504,"일"],["병의원 운영시간",2,16,"일"],["약국 운영시간",2,16,"일"],
  ["나이스",32,900,"일"],["경기데이터드림",38,240,"일"],["정부24",27,54,"일"],
].map(([name,used,limit,period])=>({name,used,limit,period}));
const changes=[
  {id:"15076764",name:"무인민원발급기",kind:"changed",fields:["설치 위치","발급 시간"]},
  {id:"15044951",name:"민방위 대피시설",kind:"failed",fields:["자료 기준일"]},
];
const freshness={items,budgets,changes};
const errors=[];
const browser=engine==="webkit" ? await webkit.launch() : await chromium.launch({channel:"chrome"});
try {
  const context=await browser.newContext({offline:true,timezoneId:"America/Los_Angeles",serviceWorkers:"block"});
  await context.route("**/*",route=>{errors.push("Unexpected request"); return route.abort()});
  const page=await context.newPage();
  page.setDefaultTimeout(3000);
  page.on("pageerror",error=>errors.push(error.message));
  page.on("console",msg=>{if(msg.type()==="error") errors.push(msg.text())});
  const text=selector=>page.locator(selector).innerText();
  const load=async (data,freshness)=>{
    const json=JSON.stringify({generatedAt,today,rows:data,freshness}).replaceAll("<","\\u003c");
    await page.goto("about:blank");
    await page.setContent(template.replace("@@CLAY@@",logo).replace("@@DATA@@",()=>json));
    await page.locator("#plot svg").waitFor();
    assert.ok(await page.locator("header img").evaluate(img=>img.complete && img.naturalWidth>0));
  };
  const layout=async()=>{
    const clipped=await page.evaluate(()=>Array.from(document.querySelectorAll("main,body,header,.card,.ranks li,.sources li,.period,.readout,.stats strong,.reports,.health-head,.state-filter button,.source-name,.source-times,.rail summary,.side-rows li,#freshRows li"))
      .filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.tagName+"."+el.className));
    assert.deepEqual(clipped,[],"Horizontal overflow");
  };
  const choose=async n=>{
    const target=page.locator('button[value="'+n+'"]');
    await target.click();
    assert.equal(await target.getAttribute("aria-pressed"),"true");
    assert.equal(await page.locator('.period button[aria-pressed="true"]').count(),1);
    assert.equal(await page.locator("#daily tr").count(),n);
    await layout();
  };
  for(const width of [320,1280]){
    await page.setViewportSize({width,height:840});
    await load(rows);
    assert.ok(await page.locator("#reports").isHidden());
    await layout();
    assert.match(await text("#generated"),/2027.01.02 12:18/);
    assert.match(await text("#dates"),/2026.12.27.*2027.01.02/);
    assert.equal(await text("#stats strong >> nth=0"),"1,098");
    assert.match(await text("#stats"),/앱 열기[\s\S]*53\.8%[\s\S]*400회 기준/);
    assert.match(await text("#rankTitle"),/기본 기능 이용 순위/);
    assert.match(await text("#origins"),/직접·출처 없음/);
    assert.match(await text("#core li:first-child"),/버스\s*237/);
    assert.equal(await page.locator("#extras li").count(),9);
    assert.ok((await page.locator("#metric").boundingBox()).height>=40);
    assert.match(await text("#depth"),/82.5%[\s\S]+40%/);
    assert.match(await text("#origins"),/42.8%/);
    assert.match(await text("#actions"),/57.4%[\s\S]+70.4%/);
    if(dir) await page.screenshot({path:join(dir,engine+"-"+width+".png"),fullPage:true});
    const chart=page.getByRole("slider");
    await chart.press("Home");
    assert.match(await text("#readout"),/124건/);
    await chart.press("ArrowRight");
    assert.match(await text("#readout"),/169건/);
    await chart.press("End");
    assert.match(await text("#readout"),/오늘[\s\S]*86건/);
    await choose(1);
    assert.equal(await text("#stats strong >> nth=0"),"86");
    await choose(30);
    await choose(90);
    await page.locator("#metric").selectOption("from_share");
    assert.match(await text("#coverage"),/확장 · 7일 기록 · 41건/);
    await page.locator("#usagePanel summary").click();
    await layout();
    await choose(7);
  }
  await page.setViewportSize({width:320,height:760});
  await load([row(0,"pageview",0),row(2,"pageview",8),row(7,"pageview",100),row(-1,"pageview",999)]);
  assert.match(await text("#coverage"),/2일 기록 · 8건/);
  assert.ok(await page.locator("#waiting").isVisible());
  assert.ok(await page.locator("#extended").isHidden());
  assert.match(await text("#readout"),/0건/);
  await page.getByRole("slider").press("ArrowLeft");
  assert.match(await text("#readout"),/기록 없음/);
  await layout();
  await load([]);
  assert.equal(await text("#stats strong >> nth=0"),"—");
  assert.match(await text("#coverage"),/자료 없음/);
  await load(["share_open","share_used","route_open","route_go","view2","day_first","bus","station"].map(
    (key,i)=>row(0,key,[2,3,0,1,6,4,123456789,123456789][i])));
  assert.match(await text("#warning"),/100%.*기간/);
  assert.match(await text("#actions article:first-child"),/150%/);
  assert.match(await text("#actions article:last-child"),/자료 없음/);
  assert.match(await text("#depth"),/10초 도달\s*0%/);
  assert.match(await text("#stats"),/공동 1위 2개/);
  assert.equal(await text("#stats article:last-child strong"),"0%");
  await layout();
  assert.ok(await page.locator("#reports").isHidden());
  const openRail=async selector=>{
    if(!await page.locator(selector).evaluate(el=>el.open))await page.locator(selector+" summary").click();
  };
  for(const width of [320,375,768,910,911,1280]){
    await page.setViewportSize({width,height:840});
    await load(rows,freshness);
    await layout();
    assert.equal(await text("#alertTotal"),"3");
    assert.equal(await page.locator("#usageTab").getAttribute("aria-selected"),"true");
    await choose(30);
    await page.locator("#metric").selectOption("bus");
    await page.getByRole("slider").press("Home");
    const selected=await text("#readout");
    await page.locator("#usageTab").press("ArrowRight");
    assert.ok(await page.locator("#usagePanel").isHidden());
    assert.equal(await page.locator("#freshTab").getAttribute("aria-selected"),"true");
    assert.equal(await page.locator("#freshRows li").count(),12);
    assert.equal(await page.locator("#freshRows li[data-state=waiting]").count(),2);
    assert.match(await text("#freshRows li:first-child"),/학원·교습소[\s\S]*2026\.12\.31 23:59[\s\S]*01\.02 12:16/);
    assert.equal(await page.locator("#freshRows li:first-child time").first().getAttribute("datetime"),"2026-12-31T14:59:00.000Z");
    assert.equal(await page.locator("#limits").evaluate(el=>el.open),width>910);
    assert.equal(await page.locator("#publicFiles").evaluate(el=>el.open),width>910);
    await layout();
    if(dir && [320,1280].includes(width))await page.screenshot({path:join(dir,engine+"-fresh-"+width+".png"),fullPage:true});
    await page.locator("#sourceGroup").selectOption("교통");
    assert.equal(await page.locator("#freshRows li").count(),3);
    assert.match(await text("#freshRows"),/돌발 상황[\s\S]*0건/);
    await page.locator('#stateFilter [data-state="waiting"]').click();
    assert.equal(await page.locator("#freshRows li").count(),1);
    assert.match(await text("#freshRows"),/도로 소통[\s\S]*재조회 가능[\s\S]*01\.02 12:48/);
    assert.doesNotMatch(await text("#freshRows"),/자료 수|1970|최근 성공/);
    await page.locator('#stateFilter [data-state="error"]').click();
    assert.match(await text("#freshRows"),/조건에 맞는 항목이 없습니다/);
    await page.locator("#sourceGroup").selectOption("");
    assert.equal(await page.locator("#freshRows li").count(),12);
    await openRail("#limits");
    await openRail("#publicFiles");
    assert.equal(await page.locator("#budgets li").count(),14);
    assert.match(await text("#freshRows"),/기상 관측[\s\S]*원본 관측[\s\S]*01\.02 12:00/);
    assert.match(await text("#budgets"),/도로 소통[\s\S]*한 달[\s\S]*79회 \/ 900회/);
    assert.equal(await page.locator("#changes a").count(),2);
    assert.equal(await page.locator("#changes a").first().getAttribute("href"),"https://www.data.go.kr/data/15044951/fileData.do");
    assert.match(await text("#changes"),/설치 위치 · 발급 시간/);
    await layout();
    await page.locator("#usageTab").click();
    assert.equal(await text("#readout"),selected);
    assert.equal(await page.locator("#metric").inputValue(),"bus");
    assert.equal(await page.locator("#daily tr").count(),30);
  }
  await page.setViewportSize({width:320,height:760});
  await load([],{items:[],budgets:[],changes:[]});
  await page.locator("#freshTab").click();
  assert.ok(await page.locator("#alertTotal").isHidden());
  assert.match(await text("#freshRows"),/갱신 기록이 없습니다/);
  await layout();
  const unsafe="</script><img src=https://fixture.invalid/blocked onerror=alert(1)>";
  await load([],{
    items:[{...items[0],name:unsafe,status:"상태".repeat(25),detail:"검토".repeat(140),count:0}],
    budgets:[{name:unsafe,used:0,limit:0,period:"일"},{name:"월별 합계",used:120,limit:100,period:"월"}],
    changes:["1234567","123456","123456789","1111111/","1111111\n",1234567,"javascript:alert(1)"]
      .map(id=>({id,name:unsafe,kind:"changed",fields:[unsafe]})),
  });
  await page.locator("#freshTab").click();
  await openRail("#limits");
  await openRail("#publicFiles");
  assert.equal(await page.locator("#freshPanel img,#freshPanel script").count(),0);
  assert.ok((await text("#freshRows")).includes(unsafe));
  assert.equal(await page.locator("#freshPanel a").count(),1);
  assert.equal(await page.locator("#changes a").getAttribute("href"),"https://www.data.go.kr/data/1234567/fileData.do");
  assert.equal(await page.locator("#changes a").getAttribute("rel"),"noopener noreferrer");
  assert.match(await text("#budgets"),/한도 0회[\s\S]*한도 초과/);
  assert.doesNotMatch(await text("#freshPanel"),/NaN|Infinity|undefined/);
  await layout();
  assert.deepEqual(errors,[]);
  console.log(engine+" dashboard ok · 320–1280px · 1/7/30/90 days · freshness, usage, KST, safe file links · 0 external requests");
} finally {
  await browser.close();
}
