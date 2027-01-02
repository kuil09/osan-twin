// node --experimental-strip-types --test scripts/check-source-dates.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const root = new URL("../src/", import.meta.url);
registerHooks({
  resolve(id, context, next) {
    if (!context.parentURL?.startsWith(root.href)) return next(id, context);
    if (id === "next/link") return next("next/link.js", context);
    if (id.endsWith(".css")) return {url:"data:text/javascript,", shortCircuit:true};
    if (!id.startsWith("@/") && !id.startsWith(".")) return next(id, context);
    const url = id.startsWith("@/") ? new URL(id.slice(2), root) : new URL(id, context.parentURL);
    if (id.endsWith(".json")) return {url:url.href, importAttributes:{type:"json"}, shortCircuit:true};
    return next(url.href + (id.startsWith("@/components/") ? ".tsx" : ".ts"), context);
  },
  load(url, context, next) {
    if (!url.endsWith(".tsx")) return next(url, context);
    const {outputText} = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      fileName:url, compilerOptions:{jsx:ts.JsxEmit.ReactJSX, target:ts.ScriptTarget.ES2022, module:ts.ModuleKind.ESNext},
    });
    return {format:"module", source:outputText, shortCircuit:true};
  },
});

const { default: SourcesPage } = await import("../src/app/sources/page.tsx");
const { OpeningHours: HourPanel, useOpeningSchedule } = await import("../src/components/OpeningHours.tsx");
function OpeningHours(props) {
  return createElement(HourPanel,{schedule:useOpeningSchedule(props)});
}
const { LifeContent } = await import("../src/components/LifeContent.tsx");
const { loadNeighborhood } = await import("../src/lib/local-data.ts");
const { facilities } = await import("../src/lib/map/municipal.ts");
const { sites } = await import("../src/lib/map/sites.ts");
const { noticeKey } = await import("../src/lib/live/notice-feed.ts");
const local = await loadNeighborhood("2026-12-31");
const render = (component,props) => renderToStaticMarkup(createElement(component,props));
const freeze = t => t.mock.timers.enable({apis:["Date"],now:Date.parse("2026-12-31T11:00:00+09:00")});

test("지도 출처는 근거 없는 확인일을 보충하지 않고 위치 기준일은 좌표 옆에만 표시한다",async t=>{
  freeze(t);
  // All current locations have been checked, so keep exercising the missing-date path.
  const sample=sites.find(s=>s.id==="osan-fire");
  const prior=sample.checkedAt;
  let html;
  try {
    delete sample.checkedAt;
    html=renderToStaticMarkup(await SourcesPage());
  } finally {
    sample.checkedAt=prior;
  }
  const group=html.split("지도에서 찾을 수 있는 장소 · ")[1].split("</details>")[0];
  const list=group.split("<li>").slice(1).map(line=>line.split("</li>")[0]);
  const entry=title=>list.find(line=>line.includes(">"+title+"</a>"));
  const missing=sites.filter(s=>!s.checkedAt);
  assert.equal(missing.length,0);
  assert.doesNotMatch(entry(sample.name),/확인/);
  for(const name of ["맑음터공원 캠핑장","오산고용복지플러스센터"]){
    assert.match(entry(name),/2026\.12\.31 확인/);
    assert.doesNotMatch(entry(name),/2020/);
    assert.match(entry(name+" 위치"),/15012892.*2020\.03\.10 자료 기준/);
    assert.doesNotMatch(entry(name+" 위치"),/확인/);
  }
});

test("운영표에 지점 확인 날짜를 표시하고 검증일이 비어 있으면 임의로 채우지 않는다",t=>{
  freeze(t);
  const timed=sites.filter(s=>s.hours||s.weeklyHours);
  assert.ok(timed.length >= 36);
  assert.equal(timed.filter(s=>!s.checkedAt).length,0);
  const withoutDate={...timed[0],checkedAt:undefined};
  assert.doesNotMatch(render(OpeningHours,{site:withoutDate}),/시간 확인일/);
  for(const site of timed){
    const html=render(OpeningHours,{site});
    if(site.checkedAt)assert.ok(html.includes("시간 확인일 "+site.checkedAt.replaceAll("-",".")),site.name);
    else assert.doesNotMatch(html,/시간 확인일/);
  }
});

test("인허가 17건은 날짜 3종을 구분하고 원파일 대신 공식 자료 안내로 연결한다",async t=>{
  freeze(t);
  const permits=local.businesses.filter(x=>x.source_id==="src-014");
  assert.equal(permits.length,17);
  const html=renderToStaticMarkup(await SourcesPage());
  const link="https://www.data.go.kr/data/15045016/fileData.do";
  const titles=[...html.matchAll(/<a href="([^"]+)"[^>]*>([^<]*)<\/a>/g)].filter(m=>m[1]===link).map(m=>m[2]);
  assert.ok(titles.some(title=>title.includes("행정안전부 식품_일반음식점")));
  for(const item of permits){
    assert.ok(item.start<=item.reference_date && item.reference_date<=item.checked_at);
    assert.equal(item.url,null);
    const detail=render(LifeContent,{item});
    assert.match(detail,/행정안전부 일반음식점 인허가정보 · 2026\.12\.29 자료 기준 · 2026\.12\.31 확인/);
    assert.doesNotMatch(detail,/file\.localdata|공고 읽기/);
    assert.ok(titles.includes(item.title),item.id);
  }
  assert.doesNotMatch(html,/file\.localdata\.go\.kr/);
  const undated=render(LifeContent,{item:{...permits[0],checked_at:""}});
  assert.match(undated,/2026\.12\.29 자료 기준/);
  assert.doesNotMatch(undated,/2026\.12\.31 확인/);
});

test("같은 원문으로 검증한 네 일정에서 게시일과 자료 확인일을 분리한다",t=>{
  freeze(t);
  const notices=facilities.flatMap(f=>f.notices??[]);
  for(const [id,day] of [["ev-004","29"],["ev-005","30"],["ev-006","28"],["ev-007","28"]]){
    const item=local.events.find(e=>e.id===id);
    const dates=notices.filter(n=>noticeKey(n.url)===noticeKey(item.url)).map(n=>n.date);
    assert.deepEqual([...new Set(dates)],["2026-12-"+day]);
    assert.equal(item.published_at,dates[0]);
    const html=render(LifeContent,{item});
    assert.ok(html.includes("2026.12."+day+" 게시"));
    assert.ok(html.includes("2026.12.31 확인"));
  }
});

test("16곳은 기관별 확인일과 검증한 주소·문의처를 표시한다",async t=>{
  freeze(t);
  const html=renderToStaticMarkup(await SourcesPage());
  const map=html.split("지도에서 찾을 수 있는 장소 · ")[1].split("</details>")[0];
  const rows = [
    ["mulhyanggi-arboretum","청학로 211","031-378-1261","forest.gg.go.kr"],
    ["osan-stadium","경기동로 15","031-371-1880","www.osuc.or.kr"],
    ["osan-fire","문헌공로 30","031-8059-7119","119.gg.go.kr"],
    ["osan-police","동부대로 596","182","ggpolice.go.kr"],
    ["gwollisa","매홀로 3 (궐동 147)",undefined,"encykorea.aks.ac.kr"],
    ["doksanseong","지곶동 155",undefined,"korean.visitkorea.or.kr"],
    ["geumam-dolmens","수목원로 449","031-8036-7648","access.visitkorea.or.kr"],
    ["osan-college-station","청학로 236","031-375-9354","www.lost112.go.kr"],
    ["sema-station","세마역로 88","031-377-7166","www.lost112.go.kr"],
    ["osan-station","역광장로 59","031-374-7788","www.lost112.go.kr"],
    ["osan-art-museum","현충로 100","031-379-9990","www.osan.go.kr"],
    ["osan-city-hall","성호대로 141","031-8036-8036","www.osanedu.go.kr"],
    ["osan-health-center","경기동로 59","031-8036-6064","www.data.go.kr"],
    ["osan-post-office","성호대로 85","031-374-2001","kphi.koreapost.go.kr"],
    ["hwaseong-osan-education","북삼미로 119","031-371-0600","www.goehs.kr"],
    ["osan-sports-center","경기동로 33","031-371-1717","www.osansports.or.kr"],
  ];
  for(const [id,road,phone,host] of rows) {
    const s=sites.find(s=>s.id===id);
    assert.equal(s.checkedAt,"2026-12-31");
    assert.ok(s.address.includes(road),id);
    assert.equal(s.phone,phone,id);
    assert.equal(new URL(s.url).hostname,host);
    const label=s.model==="station" ? s.name+" · 유실물 문의" : s.name;
    assert.ok(map.includes('href="'+s.url.replaceAll("&","&amp;")+'" target="_blank" rel="noreferrer">'+label+'</a><span class="small muted">2026.12.31 확인'),id);
    if(s.model==="station")assert.equal(s.phoneLabel,"역 유실물 문의");
    if(s.model==="police")assert.match(s.phoneLabel,/경찰 민원.*유료/);
    if(phone)assert.ok(!s.note.includes(phone));
  }
});

test("보건소 진료와 건강증진센터 연락처를 구분하고 원본 기준일을 보존한다",()=>{
  const clinic=JSON.parse(readFileSync(new URL("../data/clinics.json",import.meta.url),"utf8")).items.find(r=>r.id==="E2100041");
  const office=facilities.find(f=>f.name==="오산시보건소");
  const site=sites.find(s=>s.id==="osan-health-center");
  assert.equal(site.address,clinic.addr);
  assert.equal(site.phone,clinic.tel);
  assert.equal(office.phone,clinic.tel);
  assert.equal(site.phoneLabel,office.phoneLabel);
  assert.match(office.phoneLabel,/진료/);
  assert.ok(office.actions.some(a=>a.url==="tel:031-8036-6025"&&a.label.includes("건강증진센터")));
  assert.equal(site.coordDate,"2026-09-30");
});

test("출처에서 약국·소통·국토부 영상·경기도 공식 재생과 문전 배출 표준자료를 구분한다",async t=>{
  freeze(t);
  const html=renderToStaticMarkup(await SourcesPage());
  const links=[...html.matchAll(/<a href="([^"]+)"[^>]*>([^<]*)<\/a>/g)];
  const title=url=>links.filter(m=>m[1]===url).map(m=>m[2]).join(" ");
  const catalog=id=>title("https://www.data.go.kr/data/"+id+"/openapi.do");
  assert.match(catalog("15000576"),/약국/);
  assert.doesNotMatch(catalog("15000563"),/약국/);
  assert.match(catalog("15040463"),/교통소통/);
  assert.match(catalog("15040466"),/CCTV 화상자료/);
  assert.match(html,/CCTV 화상자료.{0,180}공공누리 제1유형/);
  assert.match(title("https://gits.gg.go.kr/web/trafficInfo/webMapInfo.do?opt=3"),/CCTV 지점/);
  assert.match(title("https://www.data.go.kr/data/15025450/standard.do"),/배출 시간/);
  assert.doesNotMatch(html,/web\/map\/webMap.do\?opt=3/);
});
