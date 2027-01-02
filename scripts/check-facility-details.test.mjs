// node --experimental-strip-types --test scripts/check-facility-details.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

// Render the actual component with the repository's public directory.
registerHooks({
  resolve(id, ctx, next) {
    if (id === "next/image") return next("next/image.js", ctx);
    if (id === "./useMediaDialog") return next(id + ".ts", ctx);
    if (["./FamilyVisit","./CityHallGuide","./OsanRentals","./SharePlace"].includes(id)) return next(id + ".tsx", ctx);
    if (id.endsWith(".module.css")) return { url: "data:text/javascript,export default {}", shortCircuit: true };
    if (id.endsWith(".css")) return { url: "data:text/javascript,", shortCircuit: true };
    if (id.endsWith(".json")) return { ...next(id, ctx), importAttributes: { type: "json" } };
    if (id.startsWith("@/")) return next(new URL("../src/" + id.slice(2) + ".ts", import.meta.url).href, ctx);
    if (id === "./parks" && ctx.parentURL?.endsWith("/map/municipal.ts")) return next("./parks.ts", ctx);
    return next(id, ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) return next(url, ctx);
    const source = ts.transpileModule(readFileSync(new URL(url), "utf8"), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    return { format: "module", source, shortCircuit: true };
  },
});
const { FacilityDetails, hasFacilityDetails } = await import("../src/components/FacilityDetails.tsx");
const { facilities } = await import("../src/lib/map/municipal.ts");
const { parks, peacePark } = await import("../src/lib/map/parks.ts");
const show = name => renderToStaticMarkup(createElement(FacilityDetails, { name }));

test("시청 민원편람과 정부24 개별 민원 안내를 분리하고 시의회 검색을 구별한다", () => {
  const html = show("오산시청");
  assert.match(html, /mId=0112010000&amp;ptIdx=341/);
  assert.match(html, /mId=0201060000&amp;ptIdx=169/);
  for (const id of ["13100000016","13100000015","13100000056","15000000098"]) {
    assert.ok(html.includes("https://www.gov.kr/mw/AA020InfoCappView.do?CappBizCD=" + id));
  }
  assert.match(html, /새 주소지 관할 동 행정복지센터/);
  assert.match(html, /위임장과 양쪽 신분증/);
  assert.match(html, /파일이 열리지 않으면/);
  assert.match(html, /pb\.lofin365\.go\.kr\/osan\/committee\/committeeOperList/);
  assert.match(html, /2025년 9월 19일 오후 2시<\/time> 오산시청 물향기실/);
  assert.match(html, /기획예산담당관 · 2025-10-16 등록/);
  assert.ok(html.includes('href="https://pb.lofin365.go.kr/cm/fileDownload.do/4000000c7204e7a-2aed-46e3-9e75-6e7dd1c2effd/5436"'));
  assert.match(html, /회의록 내려받기 \(PDF 14쪽\)/);
  assert.match(html, /2쪽에 회의 개요, 4쪽에 안건/);
  assert.match(html, /참여포상금 대상자 선정 절차는 11~12쪽/);
  assert.match(html, /오산시의회 회의별 검색/);
  assert.doesNotMatch(show("오산시보건소"), /분기별 편람/);
});

test("오산시 4분기 민원편람 쪽수와 위원회 안건·의결은 해당 공개본에만 연결한다", async () => {
  const {handbook, writtenDecisions, hasRevision, reviewedEntry}=await import("../src/lib/municipal-minutes.ts");
  const html=show("오산시청");
  assert.equal(handbook.pages,1007);
  for(const [pdf,book] of [[112,110],[113,111],[79,77],[63,61]]) {
    assert.ok(html.includes("PDF "+pdf+"쪽 (책자 "+book+"쪽)"));
  }
  for(const label of ["징수과 징수팀","민원여권과 민원행정팀","무인민원발급기 운영 안내 · PDF 1,003쪽",
      "공통 적용일이 따로 적혀 있지 않아요","2026년 11월 13일","2026년 12월 23~24일","개별 결정 통지서","원안가결"]) {
    assert.ok(html.includes(label),label);
  }
  assert.doesNotMatch(html,/12월 23일부터 적용|세액이|이의신청을 기각|이의신청을 인용|010-\d{4}-/);
  for(const doc of [handbook,...writtenDecisions]) {
    const kind=doc===handbook?"manual":"minutes";
    const row={title:doc.title,url:doc.url,date:doc.posted};
    assert.equal(reviewedEntry(row,kind),true);
    assert.equal(hasRevision(doc,[row]),false);
    for(const revised of [{...row,title:row.title+" 정정"},{...row,date:"2027-01-03"}]) {
      assert.equal(hasRevision(doc,[revised]),true);
      assert.equal(reviewedEntry(revised,kind),false);
    }
    assert.equal(html.split(doc.url.replaceAll("&","&amp;")).length,2);
  }
});

test("위원회 검토·발언·선정 결과를 구분하고 천원 단위를 만원으로 표시한다", async () => {
  const { budgetMinutes: minutes } = await import("../src/lib/municipal-minutes.ts");
  const { examined, underway, declined, feasible } = minutes.review;
  assert.equal(examined, underway + declined + feasible);
  const html = show("오산시청");
  assert.match(html, /정부24 내용 확인일.*2026-12-23 게시.*공통 적용일이 따로 적혀 있지 않아요/);
  assert.match(html, /주민 제안 51건.*46건을 검토.*7건의 우선순위/);
  assert.match(html, /요청이 나왔어요.*위원회가 선정한 사업.*11·13쪽/);
  assert.match(html, /횡단보도.*찬성 11표 · 사업비 2억 원/);
  assert.match(html, /오산 커리어 점프업.*찬성 5표 · 사업비 500만 원/);
  assert.match(html, /청소년 문화존.*찬성 2표 · 사업비 300만 원/);
  assert.match(html, /실제 집행 과정에서 달라질 수 있어요/);
  assert.match(html, /별도 추첨으로 20명/);
  assert.doesNotMatch(JSON.stringify(minutes), /010-\d{3,4}-\d{4}|대상자 명단/);
});

test("센터별 자유수영 시간, 강습, 신정 휴관, 원동초 공사 기간을 구별한다", t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T23:59:00+09:00") });
  const osan = show("오산스포츠센터");
  const segyo = show("세교복지타운 수영장");
  const won = show("원동초 스포츠센터");
  for (const html of [osan,segyo,won]) {
    assert.match(html, /일일 자유수영/);
    assert.match(html, /수영 강습/);
    assert.match(html, /fmcs\/29"/);
    assert.match(html, /fmcs\/30"/);
  }
  assert.match(osan, /3일·17일/);
  assert.match(osan, /06:00~10:50/);
  assert.match(segyo, /10일·24일/);
  assert.match(segyo, /14:00~15:50/);
  assert.match(won, /14:30~15:50/);
  assert.ok(won.indexOf("수영장 공사 휴관") >= 0 && won.indexOf("수영장 공사 휴관") < won.indexOf("평소 센터 운영시간"));
  assert.match(won, /다목적실은 12월, 체육관은 1월/);
  t.mock.timers.setTime(Date.parse("2027-01-31T23:59:59+09:00"));
  assert.match(show("원동초 스포츠센터"), /수영장 공사 휴관/);
  t.mock.timers.tick(1000);
  assert.doesNotMatch(show("원동초 스포츠센터"), /수영장 공사 휴관/);
  assert.doesNotMatch(show("오산스포츠센터"), /3일·17일/);
});

test("대관 달력과 신청을 분리하고 오색 체육관, 죽미 재개관의 범위를 구분한다", t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2027-01-01T00:00:00+09:00") });
  const stadium = show("오산종합운동장");
  const park = show("죽미체육공원 1");
  const osaek = show("오산오색문화체육센터");
  assert.match(stadium, /등록 단체만/);
  assert.match(stadium, /calendar\/2\/menu\/232/);
  assert.match(park, /calendar\/3\/menu\/242/);
  assert.match(park, /다목적체육관 재개관 예정일/);
  assert.match(osaek, /대·소체육관 대관 중단 예정/);
  assert.doesNotMatch(osaek, /자유수영/);
  for (const html of [stadium,park,osaek]) {
    assert.match(html, /fmcs\/31"/);
    assert.match(html, /빈칸은 예약 가능 표시가 아니에요/);
  }
  t.mock.timers.setTime(Date.parse("2027-01-01T23:59:59+09:00"));
  assert.match(show("죽미체육공원 1"), /다목적체육관 재개관 예정일/);
  t.mock.timers.tick(1000);
  const archived = show("죽미체육공원 1");
  assert.doesNotMatch(archived, /sports-notice|다목적체육관 재개관 예정일|당일 이용은 공원에/);
  assert.match(archived, /이전 공지.*1월 재개관 안내/);
  assert.match(archived, /calendar\/3\/menu\/242/);

  t.mock.timers.setTime(Date.parse("2027-01-17T23:59:59+09:00"));
  assert.match(show("오산오색문화체육센터"), /대·소체육관 대관 중단 예정/);
  t.mock.timers.tick(1000);
  const during = show("오산오색문화체육센터");
  assert.match(during, /대·소체육관 대관 중단 안내.*1월 18일~3월 31일/);
  assert.doesNotMatch(during, /대·소체육관 대관 중단 예정/);
  t.mock.timers.setTime(Date.parse("2027-03-31T23:59:59+09:00"));
  assert.match(show("오산오색문화체육센터"), /대·소체육관 대관 중단 안내/);
  t.mock.timers.tick(1000);
  assert.doesNotMatch(show("오산오색문화체육센터"), /sports-notice|대·소체육관 대관 중단/);
});

test("모든 시 시설의 전화와 공식 링크를 제공하고 없는 장소는 비워 둔다", () => {
  for (const entry of facilities) {
    const html = show(entry.name);
    assert.ok(hasFacilityDetails(entry.name));
    assert.ok(html.includes('href="tel:' + entry.phone + '"'), entry.name);
    for (const url of [entry.homepage, entry.noticeUrl].filter(Boolean)) {
      assert.ok(html.includes('href="' + url.replaceAll("&", "&amp;") + '"'), entry.name);
    }
    assert.doesNotMatch(html, /href="(?:undefined|null|javascript:)/);
  }
  assert.equal(show("오산역"), "");
  assert.equal(show("중앙도서관"), show("오산시 중앙도서관"));
});

test("보건소에는 발급·진료와 날짜별 공지, 주민센터 대표전화에는 연결 대상을 표시한다", t => {
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-31T10:00:00+09:00") });
  const health = show("오산시보건소");
  assert.match(health, /건강진단결과서/);
  assert.match(health, /진료 접수/);
  assert.match(health, /dateTime="2026-12-28"/i);
  assert.match(health, /최근 공지/);
  assert.doesNotMatch(show("오산시립미술관"), /최근 공지/);
  const dong = show("중앙동 행정복지센터");
  assert.match(dong, /오산시 대표 · 중앙동 연결 요청/);
  assert.equal(dong.match(/tel:031-8036-8036/g).length, 1);
  assert.match(dong, /오산시치매안심센터/);
});

test("같은 건물의 입주기관만 노출하고 예약은 캠핑장 전용 화면에 맡긴다", () => {
  const campus = show("세교복지타운");
  for (const n of ["세교복지타운 수영장", "오산장애인종합복지관", "오산노인종합복지관", "오산세교종합사회복지관"]) assert.ok(campus.includes(n));
  assert.match(show("오산고현초등학교"), /고현초꿈키움도서관/);
  assert.doesNotMatch(show("오산시립미술관"), /별도 공연장 건물/);
  assert.doesNotMatch(show("맑음터공원 캠핑장"), /예약 신청|취소·환불|입실 14/);
});

test("공원 관리와 대관을 구분하고 공용 공지의 실제 운영기관을 표시한다", () => {
  for (const park of [...parks, peacePark]) {
    const html = show(park.name);
    assert.ok(html.includes(park.manager));
    assert.ok(html.includes("환경사업소 공지"));
    assert.ok(html.includes("tel:" + park.phone));
    for (const amenity of park.amenities) assert.ok(html.includes(amenity));
  }
  assert.match(show("죽미체육공원 1"), /체육시설 대관/);
  assert.match(show("죽미령평화공원"), /목록에서 보기/);
});

test("#81 같은 건물의 행정복지센터와 도서관 공지를 구분하고 학교의 기존 표찰을 유지한다", async () => {
  const { groupVenueNews } = await import("../src/lib/map/venue-news.ts");
  const shared = { lat:37.1562238, lon:127.0654768 };
  const markers = [
    { ...shared, kind:"life", id:"office", label:"남촌동 행정복지센터" },
    { ...shared, kind:"library", id:"library", label:"오산시 청학도서관" },
    { lat:37.15431, lon:127.06261, kind:"life", id:"school", label:"오산고등학교 · 오산중학교" },
    { lat:37.1523139, lon:127.073136, kind:"life", id:"center", label:"중앙동 행정복지센터" },
  ];
  const articles = [
    { ...shared, id:"parking", place:"청학도서관 (남촌동복합청사)" },
    { ...shared, id:"office-event", place:"남촌동 주민자치센터" },
    { ...shared, id:"other", place:"다른 기관" },
    { lat:37.15430591, lon:127.06261, id:"school-event", place:"오산중학교 (경기도 오산시)" },
    { lat:37.15234, lon:127.07313, id:"lesson", place:"중앙동 주민자치센터" },
  ];
  for (const order of [markers, markers.toReversed()]) {
    const groups = groupVenueNews(articles, order, [], []);
    assert.equal(groups.size, 5);
    for (const [key,id] of [["library","parking"],["office","office-event"],["school","school-event"],["center","lesson"]]) {
      assert.deepEqual(groups.get(key)?.items.map(a=>a.id), [id]);
    }
  }
});

test("#81 통합 포털과 지점 주소가 다른 같은 글을 한 번만 세고 목록 링크는 별개로 둔다", async () => {
  const { groupVenueNews } = await import("../src/lib/map/venue-news.ts");
  const { facilityCount } = await import("../src/components/FacilityDetails.tsx");
  const branch = facilities.find(f => f.name === "오산시 소리울도서관");
  const post = branch.notices.find(n => n.url.includes("postIdx=566667"));
  const item = {lat:37.13259349,lon:127.0749143,place:"소리울도서관",id:"lesson",
    url:"https://www.osanlibrary.go.kr/intro/menu/10035/bbs/20001/bbsPostDetail.do?postIdx=566667"};
  const board = "https://www.osanlibrary.go.kr/intro/";
  const rows = [item,{...item,id:"duplicate",url:post.url},{...item,id:"a",url:board},{...item,id:"b",url:board}];
  const [group] = groupVenueNews(rows, [], [], []).values();
  assert.deepEqual(group.items.map(a=>a.id), ["lesson","a","b"]);
  const name = branch.name;
  assert.equal(facilityCount(name,post.date,[item]),facilityCount(name,post.date)-1);
  const html = renderToStaticMarkup(createElement(FacilityDetails,{name,excludeNotices:[item]}));
  assert.doesNotMatch(html, /postIdx=566667/);
  assert.match(html, /href="tel:/);
});

test("#86 최근 게시일보다 실제 모집·운영 종료일을 우선하고 같은 건물에 공지를 한 번만 싣는다", async () => {
  const { groupVenueNews } = await import("../src/lib/map/venue-news.ts");
  const { facilityCount } = await import("../src/components/FacilityDetails.tsx");
  const { municipalCalendar } = await import("../src/lib/municipal-calendar.ts");
  const posts = municipalCalendar("2026-12-31");
  const date="2027-02-02";
  const south=posts.find(e=>e.id==="youth-onycc-242");
  const southern="오산남부종합사회복지관";
  const hosts=[{name:southern,lat:37.138604,lon:127.072311},{name:"세교복지타운",lat:37.17765,lon:127.0451}];
  const groups = [...groupVenueNews(posts,[],[],hosts).values()];
  const center = groups.find(g=>g.name===southern);
  assert.deepEqual(center.items,[south]);
  assert.equal(facilityCount(southern,date),facilityCount(southern,date,[south])+1);
  assert.equal(facilityCount(southern,"2027-02-03"),facilityCount(southern,"2027-02-03",[south]));
  const segyo = groups.find(g=>g.name==="세교복지타운");
  assert.deepEqual(segyo.items.map(e=>e.place).sort(),["세교복지타운 수영장","오산세교종합사회복지관"]);
  assert.equal(facilityCount(segyo.name,"2026-12-31"),facilityCount(segyo.name,"2026-12-31",segyo.items)+2);
  const gym = posts.find(e=>e.place==="오산스포츠센터");
  assert.equal(facilityCount(gym.place,"2026-12-31"),facilityCount(gym.place,"2026-12-31",[gym])+1);
});

test("가족시설 월간표와 달력에서 원문 하나는 배지 한 건으로 합치고 별도 예약과 목록은 유지한다",async()=>{
  const { bulletinId }=await import("../src/lib/map/venue-news.ts");
  const { facilityCount }=await import("../src/components/FacilityDetails.tsx");
  const { municipalCalendar }=await import("../src/lib/municipal-calendar.ts");
  const day="2027-01-04";
  const items=municipalCalendar(day).filter(item=>item.id.startsWith("family-"));
  assert.equal(items.length,2);
  for (const item of items) {
    const source=facilities.find(f=>f.name===item.place);
    assert.ok(source.notices.some(n=>n.url===item.url));
    assert.ok(source.actions.some(n=>n.url===item.extra_url));
    assert.ok(bulletinId(item.url));
    assert.equal(bulletinId(source.noticeUrl),undefined);
    assert.equal(facilityCount(item.place,day,[item]),facilityCount(item.place,day)-1);
  }
});

test("도서관 연말연시 안내와 청학 주차 공지는 목록 만료 뒤 배지로 되살아나지 않고 이전 공지로 남는다",async t=>{
  const {facilityCount}=await import("../src/components/FacilityDetails.tsx");
  const {recentBulletins}=await import("../src/lib/map/municipal.ts");
  const {items}=JSON.parse(readFileSync("data/local_events.json","utf8"));
  const end=items.find(item=>item.id==="ev-005").end;
  const parking=JSON.parse(readFileSync("src/lib/live/verified-notices.json","utf8")).find(item=>item.id==="parking-cheonghak-564396");
  const plus=(day,n)=>new Date(Date.parse(day)+n*86400000).toISOString().slice(0,10);
  t.mock.timers.enable({apis:["Date"]});
  for(const [post,last,count] of [["568181",end,10],["564396",plus(parking.published_at,14),1]]){
    const match=n=>n.url.endsWith("postIdx="+post);
    const branches=facilities.filter(f=>f.notices?.some(match));
    assert.equal(branches.length,count);
    for(const f of branches){
      const row=f.notices.find(match);
      if(post==="564396")assert.equal(row.through,undefined);
      assert.ok(recentBulletins(f,last).includes(row));
      assert.equal(facilityCount(f.name,last),1+facilityCount(f.name,last,[row]));
      const next=plus(last,1);
      assert.ok(!recentBulletins(f,next).includes(row));
      assert.equal(facilityCount(f.name,next),facilityCount(f.name,next,[row]));
      t.mock.timers.setTime(Date.parse(next+"T00:00:00+09:00"));
      const [active,archive]=show(f.name).split("이전 공지");
      assert.ok(!active.includes("postIdx="+post));
      assert.ok(archive.includes("postIdx="+post));
    }
  }
});

test("일반 시설 공지는 미래 날짜를 숨기고 게시일을 포함해 30일 동안만 센다",async()=>{
  const {recentBulletins}=await import("../src/lib/map/municipal.ts");
  const clinic=facilities.find(f=>f.name==="오산시보건소");
  const visible=day=>recentBulletins(clinic,day).some(n=>n.url.includes("bIdx=278988"));
  assert.equal(visible("2026-12-10"),false);
  assert.equal(visible("2026-12-11"),true);
  assert.equal(visible("2027-01-09"),true);
  assert.equal(visible("2027-01-10"),false);
});

test("시청 공지는 보이는 탭에서만 재시도하고, 갱신 실패 중에도 날짜별로 만료·중복을 적용한다",async t=>{
  const original=globalThis.fetch;
  const doc=Object.assign(new EventTarget(),{visibilityState:"visible"});
  globalThis.document=doc;
  globalThis.window=globalThis;
  let stop;
  t.after(()=>{stop?.();globalThis.fetch=original;delete globalThis.document;delete globalThis.window});
  t.mock.timers.enable({apis:["Date","setTimeout"],now:Date.parse("2027-01-01T23:58:00+09:00")});
  // Frozen public entries from the 2026-12-30 snapshot. The live file rotates.
  const post=(id,date,title)=>({date,title,department:"",url:"https://www.osan.go.kr/portal/bbs/view.do?bIdx="+id+"&ptIdx=111&mId=0301010000"});
  const last=post(278812,"2026-12-03","2026 오산 e스포츠 페스타 개최 및 참가자 모집");
  const items=[last,post(279331,"2026-12-28","2026년 임업・산림 공익 직접지불금 지급 정보 공개"),
    post(279370,"2026-12-29","2027년 산업단지 출퇴근버스 운행 안내")];
  let calls=0;
  globalThis.fetch=async url=>{
    assert.equal(url,"/api/osan-notices");
    if([1,3].includes(++calls))throw Error("offline");
    return Response.json({source:"오산시청 공지사항",fetchedAt:null,
      items:calls===2 ? [...items,{...last,title:"미래 게시",date:"2027-01-04",url:last.url+"#future"}] : []});
  };
  // Keep the same component state across renders. Use the real poller, clock,
  // visibility listener and markup without a browser or external requests.
  const state=[];
  let cursor=0,subscribe;
  const react={
    useState(value){
      const index=cursor++;
      if(index>=state.length)state.push(value);
      return [state[index],next=>{state[index]=next}];
    },
    useEffect(fn){subscribe=fn},
  };
  const {outputText}=ts.transpileModule(readFileSync("src/components/CityNotices.tsx","utf8"),{
    fileName:"CityNotices.tsx",compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX},
  });
  const refs={
    react,"react/jsx-runtime":await import("react/jsx-runtime"),
    "@/lib/map/municipal":await import("../src/lib/map/municipal.ts"),
    "@/lib/map/venue-news":await import("../src/lib/map/venue-news.ts"),
    "@/lib/live/client-cache":await import("../src/lib/live/client-cache.ts"),
    "@/lib/format":await import("../src/lib/format.ts"),
  };
  const component={};
  new Function("require","exports",outputText)(id=>refs[id],component);
  const render=()=>{
    cursor=0;
    const today=new Date(Date.now()+9*3600000).toISOString().slice(0,10);
    return renderToStaticMarkup(createElement(component.CityNotices,{today,exclude:new Set(["city:279370"])}));
  };
  const flush=()=>new Promise(resolve=>setImmediate(resolve));
  const visible=value=>{
    doc.visibilityState=value?"visible":"hidden";
    doc.dispatchEvent(new Event("visibilitychange"));
  };
  render();
  stop=subscribe();
  await flush();
  assert.match(render(),/다시 시도/);
  t.mock.timers.tick(60000);
  await flush();
  assert.match(render(),/bIdx=278812/);
  assert.doesNotMatch(render(),/미래 게시|bIdx=279370|다시 시도/);
  t.mock.timers.tick(120000);
  await flush();
  assert.equal(calls,2);
  visible(false);
  t.mock.timers.tick(30 * 60_000);
  await flush();
  assert.equal(calls,2);
  visible(true);
  await flush();
  assert.equal(calls,3);
  assert.match(render(),/보관 자료를 다시 불러오지 못했어요/);
  assert.match(render(),/bIdx=279331/);
  assert.doesNotMatch(render(),/bIdx=278812|미래 게시/);
  t.mock.timers.tick(60000);
  await flush();
  assert.match(render(),/보관 공지가 없어요/);
  assert.doesNotMatch(render(),/보관 자료를 다시 불러오지 못했어요|bIdx=279331/);
  stop();
  stop=undefined;
  visible(true);
  t.mock.timers.tick(60000);
  await flush();
  assert.equal(calls,4);
});
