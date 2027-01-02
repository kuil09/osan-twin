// node --test scripts/check-osaek-pay.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { test } from "node:test";
import { compileFunction } from "node:vm";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { eligible, fromApi, fromCsv, localPlaces, matchOsaekRows } from "./build-osaek-pay.mjs";

function load(path, dependencies = {}) {
  const url = new URL(path, import.meta.url);
  const { outputText } = ts.transpileModule(readFileSync(url, "utf8"), {
    fileName: url.pathname,
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS,
      esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
  });
  const exports = {};
  compileFunction(outputText, ["exports", "require"])(exports, id => dependencies[id] ?? createRequire(url)(id));
  return exports;
}
const pay = load("../src/lib/osaek-pay.ts");
const badges = load("../src/lib/osaek-badges.ts",{
  "./osaek-pay":pay,"./share":load("../src/lib/share.ts"),
});
const { MerchantBadge } = load("../src/components/OsaekPay.tsx", {
  "@/lib/osaek-pay": pay, "@/lib/osaek-badges":badges,
  "@/lib/live/client-cache":{}, "./osaek-pay.module.css": {},
});
const archive = JSON.parse(readFileSync(new URL("../src/lib/live/osaek-reviewed.json",import.meta.url),"utf8"));
const feed = {...badges.badgeFlags(archive.items),asOf:archive.asOf,stale:false,validUntil:Date.now()+60000};
function OsaekPay({name,address,data=feed}) {
  const merchant = pay.findOsaekPay(name,address);
  return merchant && createElement(MerchantBadge,{merchant,feed:data});
}
const render=(name,address,data)=>renderToStaticMarkup(createElement(OsaekPay,{name,address,data}));

test("가맹점명의 공백만 허용하고 지점명·도로·본번·부번·층·호가 다르면 숨긴다", () => {
  const row = {name:"오색 약국 오산점", address:"경기 오산시 시장길 20-1, 2층 203호 (오산동)"};
  const lookup = pay.indexOsaekMerchants([row]);
  assert.equal(lookup("오색약국 오산점", "경기도 오산시 시장길 20-1, 2층 203호"), row);
  assert.equal(lookup("오색약국오산점", "시장길20-1"), row);
  for (const address of ["시장길 20", "시장길 20-10", "시장길 20-1 3층", "시장길 20-1 204호",
    "시장길 20-1 지하2층", "시장길 20-1-2", "시장길 20-1동", "성호새싹길 20-1",
    "경기도 평택시 시장길 20-1", "오산동 20-1", ""]) {
    assert.equal(lookup(row.name, address), undefined, address);
  }
  for (const name of ["오색약국", "오색 약국 오산역점", "", "오색약국(오산점)"])
    assert.equal(lookup(name, row.address), undefined);
  const duplicate = pay.indexOsaekMerchants([row, {...row}]);
  assert.equal(duplicate(row.name, row.address), undefined);
});

const paid = {
  SIGUN_NM:"오산시", CMPNM_NM:"오색 약국", REFINE_ROADNM_ADDR:"경기도 오산시 시장길 5",
  LEAD_TAX_MAN_STATE:"계속사업자", LEAD_TAX_MAN_STATE_CD:"01", CLSBIZ_DAY:null,
};
test("경기도 자료에서 계속사업자만 남기고 휴업·폐업·자료누락·타시군·문자 깨짐은 제외한다", () => {
  assert.deepEqual(eligible(paid), {name:"오색 약국", address:"경기도 오산시 시장길 5"});
  for (const change of [{SIGUN_NM:"평택시"}, {LEAD_TAX_MAN_STATE:"휴업자"},
    {LEAD_TAX_MAN_STATE_CD:"02"}, {LEAD_TAX_MAN_STATE_CD:"03"}, {LEAD_TAX_MAN_STATE_CD:""},
    {CLSBIZ_DAY:"2026-12-31"}, {CMPNM_NM:"오색�국"}, {REFINE_ROADNM_ADDR:"경기도 평택시 시장길 5"},
    {REFINE_ROADNM_ADDR:""}]) assert.equal(eligible({...paid,...change}), undefined);
});

test("정식 키 없는 표본은 사용하지 않고 오산시 API 전 페이지의 합을 검증한다", async () => {
  const requests = [];
  const fake = async url => {
    assert.equal(url.origin + url.pathname,"https://openapi.gg.go.kr/RegionMnyFacltStus");
    assert.equal(url.searchParams.get("SIGUN_NM"),"오산시");
    const page = Number(url.searchParams.get("pIndex"));
    requests.push(page);
    const row = Array.from({length:page === 1 ? 1000 : 1},(_,i)=>({...paid, FRCS_NO:page+"-"+i, CMPNM_NM:"테스트"+page+"-"+i}));
    return Response.json({RegionMnyFacltStus:[{head:[{list_total_count:1001},{RESULT:{CODE:"INFO-000"}}]},{row}]});
  };
  await assert.rejects(fromApi("",fake));
  await assert.rejects(fromApi("sample",fake));
  assert.deepEqual(requests, []);
  const result = await fromApi("fixture",fake);
  assert.equal(result.active.length,1001);
  assert.deepEqual(requests,[1,2]);
  await assert.rejects(fromApi("fixture",async()=>Response.json({RegionMnyFacltStus:[
    {head:[{list_total_count:7000},{RESULT:{CODE:"INFO-000"}}]}, {row:Array(5).fill(paid)},
  ]})));
  await assert.rejects(fromApi("fixture",async()=>new Response("<html/>")));
});

test("페이지가 겹치면 기존 점포를 상호로 묶어 다시 대조하고 복수 가맹 등록은 여전히 제외한다", async () => {
  const previous = ["오색 약국","세교약국","이전약국"].map(name=>({name,address:paid.REFINE_ROADNM_ADDR}));
  const full = Array.from({length:1000},(_,i)=>({...paid,FRCS_NO:String(i),CMPNM_NM:"금암"+i}));
  const page = (row,count=row.length)=>Response.json({RegionMnyFacltStus:[
    {head:[{list_total_count:count},{RESULT:{CODE:"INFO-000"}}]}, {row},
  ]});
  const visits=[];
  const fake = async (url, options)=>{
    const title = url.searchParams.get("CMPNM_NM");
    visits.push(title || url.searchParams.get("pIndex"));
    assert.equal(url.searchParams.get("SIGUN_NM"),"오산시");
    assert.equal(options.redirect,"error");
    if (title) return page([
      {...paid,FRCS_NO:"A"},{...paid,FRCS_NO:"B",CMPNM_NM:"세교약국"},
      {...paid,FRCS_NO:"C",CMPNM_NM:"세교약국"},
      {...paid,FRCS_NO:"D",CMPNM_NM:"이전약국",LEAD_TAX_MAN_STATE_CD:"03"},
    ]);
    return page(url.searchParams.get("pIndex")==="1"?full:full.slice(0,4),1004);
  };
  const shifted = (fillGap) => async url => {
    const size = Number(url.searchParams.get("pSize"));
    const num = Number(url.searchParams.get("pIndex"));
    const one = fillGap ? [...full,{...paid,FRCS_NO:"1000"}] : [...full,full[0]];
    return page((size === 1000 ? [...full,full[0]] : one).slice((num-1)*size,num*size),1001);
  };
  await assert.rejects(fromApi("fixture",shifted(false)),/전체 가맹점 수/);
  const complete=await fromApi("fixture",shifted(true));
  assert.equal(complete.unique,1001);
  assert.equal(complete.extraPages,2);
  const result=await fromApi("fixture",fake,previous);
  assert.deepEqual(visits,["1","2","약국"]);
  assert.equal(result.overlap,4);
  assert.equal(result.unique,1004);
  assert.equal(result.lookups,1);
  assert.equal(result.active.length,1003);
  assert.deepEqual(matchOsaekRows(previous,result.active).merchants,[previous[0]]);
  assert.doesNotMatch(JSON.stringify(result),/FRCS_NO|fixture/);
  await assert.rejects(fromApi("fixture",async url=>url.searchParams.has("CMPNM_NM")?
    page([{...paid,FRCS_NO:"X",CMPNM_NM:"시장"}]):fake(url,{redirect:"error"}),previous),/검색 조건/);
  await assert.rejects(fromApi("fixture",async url=>url.searchParams.get("pIndex")==="1"?
    page(full,1001):page([{...full[0],CMPNM_NM:"세교약국"}],1001)),/바뀌었습니다/);
});

test("파일에서 따옴표·쉼표와 나뉜 문자를 읽고 지역·휴폐업과 실제 점포 주소를 대조한다", async () => {
  const data = ["시군명,상호명,정제도로명주소,휴폐업상태,휴폐업상태코드,폐업일자",
    '오산시,"오색""약국","경기 오산시 시장길 5, 1층",계속사업자,01,',
    "평택시,오색약국,경기 오산시 시장길 5,계속사업자,01,",
    ...Array(5).fill("오산시,다른점포,경기 오산시 시장길 5,폐업자,03,20251231")].join("\r\n");
  const bytes = new TextEncoder().encode(data);
  const {count, active} = await fromCsv(Array.from(bytes,b=>Uint8Array.of(b)),"utf-8");
  assert.equal(count,6);
  assert.deepEqual(active,[{name:'오색"약국',address:"경기 오산시 시장길 5, 1층"}]);
  const place = {name:'오색"약국',address:"시장길 5",group:"시장"};
  assert.equal(matchOsaekRows([place],active).merchants.length,1);
  assert.equal(matchOsaekRows([{...place,address:"시장길 6"}],active).merchants.length,0);
  await assert.rejects(fromCsv([new TextEncoder().encode("<html>error</html>")],"utf-8"));
});

test("정식 경기데이터드림 목록에서 실제 서비스 대상만 남기고 식별번호를 저장하지 않는다", () => {
  const snapshot = JSON.parse(readFileSync(new URL("../src/lib/osaek-pay-data.json", import.meta.url), "utf8"));
  assert.match(snapshot.checkedOn, /^\d{4}-\d{2}-\d{2}$/);
  assert.ok(["api","csv"].includes(snapshot.method));
  assert.equal(snapshot.source,"https://www.data.go.kr/data/15058640/openapi.do");
  const places = localPlaces();
  const {counts, merchants} = matchOsaekRows(places, snapshot.merchants);
  assert.deepEqual(merchants,snapshot.merchants);
  for (const row of merchants) {
    assert.match(row.address, /^경기(?:도)?\s*오산시/);
    assert.deepEqual(Object.keys(row).sort(), ["address","name"]);
  }
  for (const group of ["생활","시장","clinics","pharmacies"]) assert.ok(counts[group], group);
});

test("경기 목록의 일치 항목만 시청 검색과 조회일을 표시하고 결제수단은 단정하지 않는다", () => {
  const {name,address} = localPlaces().find(p => p.group === "시장" && pay.findOsaekPay(p.name,p.address));
  const html = render(name,address);
  assert.match(html,/오색전 가맹점/);
  assert.match(html,/경기도 목록/);
  assert.ok(html.includes(feed.asOf));
  const merchant = pay.findOsaekPay(name,address);
  assert.ok(html.includes("https://www.osan.go.kr/money/front/member/search.do?keyword=" + encodeURIComponent(merchant.name)));
  assert.doesNotMatch(html,/온누리|카드 결제|모바일 결제|미확인|실시간/);
  assert.equal(render(name,"시장길 999999"),"");
  assert.equal(render("다른 상호",address),"");
});

// Resolve just the detail component in the Node renderer. The real pages must
// keep the merchant data out of the initial map and directory bundles.
const hidden = () => null;
const sharePlace = load("../src/components/SharePlace.tsx", {
  "@/lib/share": load("../src/lib/share.ts"), "./useMediaDialog": load("../src/components/useMediaDialog.ts"),
  "@/lib/usage-client": {startUsageAction:()=>()=>{}}, "./share-place.module.css": {},
});
const viewDeps = {
  "next/image": hidden, "next/link": hidden,
  "next/dynamic": (loader, options) => {
    if (!String(loader).includes("OsaekPay")) return hidden;
    assert.equal(options.ssr, false);
    return OsaekPay;
  },
  "@/lib/format": load("../src/lib/format.ts"),
};

test("오색시장에서 건물 및 온누리 정보와 선택한 점포의 오색전 가맹 여부를 분리한다", () => {
  const guide = load("../src/app/market/osaek/guide.ts");
  const selected = {};
  const { MarketGuide } = load("../src/app/market/osaek/MarketGuide.tsx", {
    ...viewDeps, "@/components/SharePlace": sharePlace, "./guide": guide, "./market.module.css": {}, "./MarketMap": {MarketMap:hidden},
    "./useMarketView": {useMarketView:()=>selected},
  });
  const show = hash => {
    selected.view = guide.readView(hash);
    return renderToStaticMarkup(createElement(MarketGuide));
  };
  assert.doesNotMatch(show("#shops"), /오색전/);
  assert.doesNotMatch(show("#성호새싹길-3"), /오색전/);
  assert.match(show("#성호새싹길-3/소문난국"), /소문난국 오색전 가맹점/);
  const other = show("#성호새싹길-3/꾸움빵집");
  assert.match(other,/온누리 가맹점/);
  assert.match(other,/aria-label="꾸움빵집 공유하기"/);
  assert.doesNotMatch(other,/오색전/);
});

test("생활 가게·병의원·약국 상세에 상호와 도로명이 맞는 배지만 한 번 표시한다", () => {
  const { PlaceDetails } = load("../src/components/PlaceDetails.tsx", {
    ...viewDeps, "./places.css": {}, "./PlaceVideos": {VenueVideos:hidden},
    "./SharePlace": sharePlace,
    "@/lib/share-visit": {nearbyShare:()=>({})},
    "./ServiceLinks": load("../src/components/ServiceLinks.tsx", {
      "./services.module.css": {},
      "@/lib/local-services/guide": load("../src/lib/local-services/guide.ts", {
        "@/lib/weather-status": load("../src/lib/weather-status.ts"),
      }),
    }),
    "./FacilityDetails": {hasFacilityDetails:()=>false, FacilityDetails:hidden},
    "./OpeningHours": {OpeningHours:hidden, useOpeningSchedule:()=>({})}, "@/lib/service-day": {},
    "@/lib/place-format": load("../src/lib/place-format.ts"),
    "@/lib/public-exposure": load("../src/lib/public-exposure.ts"),
  });
  const show = (kind,name,addr,lat=null,lon=null) => renderToStaticMarkup(createElement(PlaceDetails, {
    place:{id:"test", kind, name, addr, lat, lon}, icon:"/clay/shop.png", showService:()=>{},
  }));
  const library = show("library", "테스트도서관", "경기도 오산시", 37.15, 127.07);
  assert.match(library,/aria-label="테스트도서관 공유하기"/);
  assert.match(library,/data-entry="around-charger"/);
  assert.doesNotMatch(library,/오색전/);
  for (const [kind,name,addr] of [
    ["shop","동부삼환세탁소","경기도 오산시 경기대로 99-17 (원동, 동부삼환상가 110호)"],
    ["clinic","해독한의원","경기도 오산시 경기대로 107, 1층 (원동)"],
    ["pharmacy","조약국","오산로278번길 17"],
  ]) {
    assert.equal(show(kind,name,addr).match(/>오색전 가맹점</g)?.length,1);
    assert.doesNotMatch(show(kind,name,"경기도 오산시 시장길 9999"),/오색전/);
    assert.doesNotMatch(show("library",name,addr),/오색전/);
  }
});

test("명부 날짜·중복·다른 배포·자정 만료를 반영하고 상호나 주소를 응답에 싣지 않는다", () => {
  const {name,address}=localPlaces().find(p=>p.group==="시장" && render(p.name,p.address));
  const merchant=pay.findOsaekPay(name,address);
  assert.ok(render(name,address).includes(archive.asOf));
  assert.ok(JSON.stringify(feed).length<1024);
  assert.doesNotMatch(JSON.stringify(feed),/가맹|시장길|address|name|lat|lon|items/);
  for (const rows of [[],[{...merchant,multiple:true}],[merchant,merchant],[{...merchant,address:"평택시 시장길 4"}]]) {
    assert.equal(render(name,address,{...feed,...badges.badgeFlags(rows)}),"");
  }
  for (const override of [{revision:"old"},{flags:"1"},{validUntil:Date.now()},{validUntil:undefined}])
    assert.equal(render(name,address,{...feed,...override}),"");
  assert.equal(render(name,address,null),"");
  const historical=render(name,address,{...feed,stale:true});
  assert.match(historical,/오색전 가맹 이력/);
  assert.doesNotMatch(historical,/오색전 가맹점/);
});
