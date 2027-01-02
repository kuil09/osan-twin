// node --experimental-strip-types --test scripts/check-local-services.test.mjs
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {registerHooks} from "node:module";
import test from "node:test";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import ts from "typescript";

const src=new URL("../src/",import.meta.url);
const read=file=>readFileSync(new URL(file,src),"utf8");
registerHooks({resolve(id,ctx,next) {
  if(!ctx.parentURL?.startsWith(src.href) || !(id.startsWith("@/") || id.startsWith(".")))return next(id,ctx);
  const url=id.startsWith("@/")?new URL(id.slice(2),src):new URL(id,ctx.parentURL);
  if(id.endsWith(".json"))return {url:url.href,importAttributes:{type:"json"},shortCircuit:true};
  return next(url.href+".ts",ctx);
}});
const guide=await import("../src/lib/local-services/guide.ts");
const catalog=await import("../src/lib/local-services/catalog.ts");
const {serviceHash,serviceRoute,guideTopics,winterShortcut}=guide;
const {loadCatalog,serviceGroups,findService,visitDays,hoursFor}=catalog;
const {shareCode}=await import("../src/lib/share.ts");
const {pointInRing}=await import("../src/lib/map/project.ts");
const kinds=["kiosk","shelter","charger","ice","grit","yellow","care","inspection"];
const data=Object.fromEntries(await Promise.all(kinds.map(async k=>[k,await loadCatalog(k)])));
const list=(kind,params={},anchor)=>serviceGroups(data[kind].rows,{kind,...params},anchor);
const rows=kind=>data[kind].rows;
const onDay=date=>visitDays(new Date(date+"T12:00:00+09:00"))[0];
const isPublicPhone=phone=>/^(031|070)-\d{3,4}-\d{4}$/.test(phone);

test("seven menu entries expose exactly eight routes, with winter roads sharing one entry",()=>{
  assert.deepEqual(guideTopics,kinds.filter(k=>k!=="grit"));
  assert.equal(serviceHash(),"#services");
  for(const kind of kinds){
    assert.equal(serviceRoute(serviceHash(kind)),kind);
    assert.equal(data[kind].kind,kind);
    assert.equal(!!data[kind].mobility,kind==="charger");
    assert.ok(rows(kind).every(r=>r.service===kind));
  }
  for(const invalid of ["#services","#services/","#services/mobility","#services/toString",
    "#services/__proto__","#services/kiosk?lat=37","#services/charger/1","#site-kiosk"])
    assert.equal(serviceRoute(invalid),undefined);
});

test("catalog reads ignore private context and do not contact external providers",async t=>{
  const network=t.mock.method(globalThis,"fetch",()=>{throw Error("unexpected network call")});
  for(const kind of kinds){
    const source=await loadCatalog(kind);
    serviceGroups(source.rows,{kind,query:"private-test-home"},{name:"private-test-home",lat:37.15,lon:127.07});
    assert.ok(!JSON.stringify(source).includes("private-test-home"));
  }
  assert.equal(network.mock.callCount(),0);
});

test("ten official releases distinguish row dates, file dates and retrieval dates",()=>{
  const [civic,daily,street]=["civic","daily","street"].map(n=>JSON.parse(read("lib/local-services/"+n+".json")));
  const meta=[...civic.sources,...daily.sources,...street.sources];
  assert.equal(meta.length,10);
  const files=new Set(["15076764","15044951","15067396"]);
  for(const s of meta){
    assert.equal(s.provider,files.has(s.id)?"행정안전부":"경기도 오산시");
    assert.equal(s.url,"https://www.data.go.kr/data/"+s.id+"/"+(files.has(s.id)?"fileData":"standard")+".do");
    const hashes=[s.sha256].flat();
    assert.equal(hashes.length,files.has(s.id)?1:Math.ceil(s.total/10_000));
    if(!files.has(s.id))hashes.push(s.headerSha256);
    assert.ok(hashes.every(h=>/^[0-9a-f]{64}$/.test(h)),s.id);
    if(s.asOf)assert.ok(s.asOf<=s.checked);
  }
  assert.deepEqual(meta.filter(s=>s.license==="저작자표시").map(s=>s.id).sort(),["15114125","15129438","15139216"]);
  for(const [id,key] of [["15076764","kiosks"],["15044951","shelters"]]){
    const source=meta.find(s=>s.id===id);
    const dates=civic[key].map(r=>r.asOf).sort();
    assert.equal(source.count,dates.length);
    assert.deepEqual([dates[0],dates.at(-1)],[source.modifiedFrom,source.modifiedTo]);
    assert.ok(civic[key].every(r=>r.asOf<=r.updated && r.updated<=source.checked));
  }
  const byId={"15034533":daily.chargers,"15028207":daily.mobility,"15129438":daily.care,
    "15021107":daily.inspections,"15067396":street.ice,"15114125":street.grit,"15139216":street.yellow};
  for(const [id,items] of Object.entries(byId)){
    const source=meta.find(s=>s.id===id);
    assert.ok(items.every(r=>r.asOf===source.asOf));
    assert.equal(source.local,id==="15114125"?items.reduce((n,r)=>n+r.count,0):items.length);
  }
  const cross=meta.find(s=>s.id==="15028201");
  assert.equal(cross.total,cross.limit);
  assert.equal(cross.local,1439);
});

test("co-located machines share a marker but keep distinct detail and sharing IDs",()=>{
  const totals={kiosk:[21,18,18],shelter:[71,71,71],charger:[24,23,23],
    ice:[11,11,19],grit:[86,86,86],yellow:[25,25,25],care:[9,9,9],inspection:[9,9,9]};
  const ids=new Set(),codes=new Set();
  const areas=JSON.parse(read("lib/map/district-boundaries.json")).features
    .flatMap(f=>f.geometry.coordinates).map(poly=>poly.map(ring=>ring.map(([x,z])=>({x,z}))));
  for(const kind of kinds){
    const groups=list(kind),markers=groups.flatMap(g=>g.markers);
    assert.deepEqual([rows(kind).length,groups.length,markers.length],totals[kind],kind);
    assert.deepEqual(groups.flatMap(g=>g.items.map(i=>i.id)).sort(),rows(kind).map(r=>r.id).sort());
    assert.equal(new Set(markers.map(m=>m.id)).size,markers.length);
    for(const g of groups){
      for(const r of g.items){
        assert.match(r.id,new RegExp("^"+kind+"-[a-z0-9-]+$"));
        const code=shareCode(kind,r.id);
        assert.ok(!ids.has(r.id) && !codes.has(code));
        ids.add(r.id);codes.add(code);
        assert.equal(findService(groups,r.id),g);
      }
      for(const m of g.markers){
        assert.equal(findService(groups,m.id),g);
        const contains=ring=>pointInRing(m.lon,m.lat,ring);
        assert.ok(areas.some(([outer,...holes])=>contains(outer) && !holes.some(contains)),m.id);
      }
      if(g.items.length>1){
        assert.equal(g.markers.length,1);
        assert.equal(new Set(g.items.map(r=>r.detail)).size,g.items.length);
        assert.ok(g.items.every(r=>r.lat===g.markers[0].lat && r.lon===g.markers[0].lon));
      }
    }
    assert.equal(findService(groups,"invalid-id"),undefined);
  }
  const buildings=rows("kiosk").filter(row=>row.coordinateBasis==="building");
  assert.deepEqual(buildings.map(row=>[row.name,row.lat,row.lon]).sort(),[
    ["남촌동 행정복지센터",37.1562238,127.0654768],["부산동 생활문화센터",37.1526558,127.0914765],
  ]);
  assert.ok(list("kiosk").every(g=>g.markers.length===1));
  assert.equal(list("grit").reduce((n,g)=>n+g.items[0].count,0),105);
});

test("query boundaries, filters and missing coordinates preserve all applicable facilities",()=>{
  assert.equal(list("charger",{query:"오산 시청"})[0].items.length,2);
  assert.equal(list("charger",{query:"오산시청"}).length,1);
  assert.deepEqual(list("charger",{query:"경기도 오산시 청학로 236"}).map(g=>g.title),["오산대역"]);
  assert.equal(list("inspection",{query:"th 모터스"})[0].title,"TH모터스");
  assert.equal(list("kiosk",{query:"없는 시설"}).length,0);
  for(const [kind,filter,total] of [["kiosk","registry",12],["charger","air",6],["inspection","taxi",7]])
    assert.equal(list(kind,{filter}).flatMap(g=>g.items).length,total);
  const [anchor]=rows("kiosk");
  const groups=list("kiosk",{},anchor);
  assert.equal(groups[0].distance,0);
  assert.equal(groups[0].title,anchor.name);
  assert.ok(groups.slice(1).every((g,i)=>g.distance>=groups[i].distance));
  const missing={...anchor,lat:null,lon:null,coordinateBasis:"none"};
  const [unmapped]=serviceGroups([missing],{kind:"kiosk"},anchor);
  assert.ok(!unmapped.markers.length && unmapped.distance===undefined);
});

test("KST visits prioritize declared holidays, keep Sunday unknown and honor machine exceptions",()=>{
  assert.equal(visitDays(new Date("2026-12-31T14:59:59Z"))[0].date,"2026-12-31");
  const days=visitDays(new Date("2026-12-31T15:00:00Z"));
  assert.equal(days[0].date,"2027-01-01");
  assert.deepEqual(days.map(d=>d.slot),["holiday","saturday","sunday","weekday","weekday","weekday","weekday"]);
  const lunar=visitDays(new Date("2027-02-06T00:00:00+09:00"));
  assert.deepEqual(lunar.slice(0,4).map(d=>d.slot),Array(4).fill("holiday"));
  const [holiday,saturday,sunday,monday]=days;
  for(const machine of [...rows("kiosk"),...rows("charger")]){
    assert.equal(hoursFor(machine,sunday),undefined);
    assert.ok(!Object.values(machine.hours).includes("00:00–00:00"));
  }
  assert.ok(rows("kiosk").every(r=>hoursFor(r,saturday)===undefined));
  for(const d of [saturday,holiday]){
    const times=rows("charger").map(r=>hoursFor(r,d));
    assert.equal(times.filter(x=>x===undefined).length,21);
    assert.equal(times.filter(x=>x==="05:00–23:00").length,3);
  }
  const machine=name=>rows("kiosk").find(r=>r.name===name);
  assert.equal(hoursFor(machine("오산시 보건소"),holiday),"공휴일 휴무");
  assert.equal(hoursFor(machine("신장2동 행정복지센터"),holiday),undefined);
  assert.equal(hoursFor(machine("오산시청 (내부)"),monday),"24시간");
  for(const name of ["이마트","롯데마트"]){
    for(const d of ["2027-01-13","2027-01-27"])assert.equal(hoursFor(machine(name),onDay(d)),"정기 휴무");
    for(const d of ["2027-01-06","2027-01-20"])assert.equal(hoursFor(machine(name),onDay(d)),"10:00–23:00");
  }
  assert.equal(hoursFor(rows("inspection")[0],holiday),undefined);
});

test("학교명과 지번이 어긋나는 원본을 학교 지정 표식으로 사용하지 않는다",()=>{
  const pads=rows("yellow");
  assert.equal(pads.length,25);
  assert.equal(pads.filter(p=>p.roads.length>0).length,22);
  assert.ok(pads.every(p=>!p.name.includes("초등학교") && p.nearbySchools.every(s=>s.meters<=400)));
  const [match]=list("yellow",{query:"매홀초"});
  assert.equal(match.items[0].address,"경기도 오산시 수청동 542");
  assert.deepEqual(match.items[0].roads,["청학로173번길","매홀로"]);
  assert.deepEqual(match.items[0].nearbySchools,[{name:"매홀초등학교",meters:237}]);
  assert.equal(list("yellow",{query:"매홀로"})[0].title,match.title);
  const saved=pads.find(p=>p.id==="yellow-e2247bc320ec56");
  assert.equal(saved.name,"원동 914 옐로카펫");
  assert.equal(saved.address,"경기도 오산시 원동 914");
  assert.equal(saved.nearbySchools[0].name,"오산원당초등학교");
  assert.equal(saved.crossingCoincident,false);
});

test("a road uses only its published endpoints and the nearest one determines straight-line distance",()=>{
  const selected=rows("ice").find(r=>r.points.length===2);
  const last=selected.points[1],g=list("ice",{},last)[0];
  assert.equal(g.distance,0);
  assert.equal(g.markers[0].id,last.id);
  assert.equal(g.items[0].id,selected.id);
  for(const group of list("ice")){
    assert.deepEqual(group.markers.map(p=>p.id),group.items[0].points.map(p=>p.id));
    assert.equal(group.markers.length,new Set(group.markers.map(p=>p.lat+","+p.lon)).size);
  }
  assert.equal(rows("yellow").filter(r=>r.crossingCoincident).length,19);
  assert.equal(rows("yellow").filter(r=>r.crossingNearby&&!r.crossingCoincident).length,4);
  assert.ok(list("yellow").every(g=>Number.isFinite(g.markers[0].roadAngle)));
  const now=Date.parse("2027-01-02T12:05:00+09:00");
  const sky={source:"kma",observed_at:"2027-01-02T12:00:00+09:00",temp_c:2,kma_pty:0};
  assert.equal(winterShortcut(sky,now),false);
  for(const patch of [{temp_c:0},{kma_pty:2},{kma_pty:3}])assert.equal(winterShortcut({...sky,...patch},now),true);
  assert.equal(winterShortcut({...sky,source:"snapshot",temp_c:-8},now),false);
  assert.equal(winterShortcut({...sky,temp_c:-8},now+3*3600_000),false);
});

test("only facility contacts are published, never private mobile, child or representative data",()=>{
  const mobility=data.charger.mobility;
  const publicRows=[...kinds.flatMap(rows),mobility];
  assert.ok(publicRows.every(r=>!r.phone || isPublicPhone(r.phone)));
  // Coordinates can contain an incidental eleven-digit sequence after the decimal point.
  const text=JSON.stringify(publicRows,(key,v)=>["lat","lon","roadAngle"].includes(key) && typeof v==="number"?null:v);
  assert.ok(!/(?:01[016789][-. ]?\d{3,4}[-. ]?\d{4}|[\w.-]+@[\w.-]+\.[a-z]+|대표자명|아동명|현원수|종사자수|주민등록|집주소)/i.test(text));
  for(const r of rows("care")){
    assert.ok(isPublicPhone(r.phone) && r.capacity>0);
    assert.deepEqual(Object.keys(r).sort(),["address","asOf","capacity","id","lat","lon","name","operatorType","phone","service"]);
  }
  assert.equal(rows("care").filter(r=>r.phone.startsWith("070-")).length,2);
  assert.equal(mobility.phone,"031-378-7816");
  assert.equal(mobility.bookingUrl,"https://ggsts.gg.go.kr/");
  assert.equal(mobility.guideUrl,"https://www.osuc.or.kr/cms/content/view/222");
  assert.ok(!("hours" in mobility));
  assert.deepEqual(mobility.services.map(r=>[r.phone,r.hours]),[["1666-0420","24시간 운행"],["031-378-7816","07:00–21:00 운행"]]);
  assert.match(mobility.services[1].booking,/주말·공휴일 08:00–19:00/);
  assert.ok(rows("inspection").every(r=>r.kind==="민간" && r.services.includes("정기검사")
    && !r.services.includes("종합검사") && !r.bookingUrl && isPublicPhone(r.phone)));
});

// Exercise the real hook and component without a browser, geolocation, third-party
// requests or timers. Only the hook scheduler and unrelated UI widgets are replaced.
function isolated(file,refs){
  const {outputText}=ts.transpileModule(read("components/"+file),{
    fileName:file,compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}
  });
  const output={};
  new Function("require","exports",outputText)(id=>{
    assert.ok(Object.hasOwn(refs,id),id);
    return refs[id];
  },output);
  return output;
}

const cards=await import("../src/lib/local-services/share-facts.ts");
const {serviceShareFacts}=cards;
const factValues=row=>serviceShareFacts(row).facts.map(f=>f.value);

test("생활시설 공유카드는 공개된 항목 세 줄과 원자료 날짜만 사용한다",()=>{
  for(const kind of kinds)for(const row of rows(kind)){
    const card=serviceShareFacts(row);
    assert.deepEqual(Object.keys(card).sort(),["asOf","category","facts"]);
    assert.equal(card.asOf,row.asOf);
    assert.match(card.asOf,/^\d{4}-\d{2}-\d{2}$/);
    assert.ok(card.category && card.category.length<=15);
    assert.ok(card.facts.length>=1 && card.facts.length<=3);
    for(const fact of card.facts){
      assert.deepEqual(Object.keys(fact).sort(),["label","value"]);
      assert.ok(fact.label.trim() && fact.label.length<=6);
      assert.ok(fact.value.trim() && fact.value.length<=32,fact.value);
      assert.doesNotMatch(fact.value,/…|영업 중|현재 개방|남은 자리|미확인|우리집|오늘|거리순/);
    }
    // Inject context that must have no influence on a public image.
    assert.deepEqual(serviceShareFacts({...row,lat:37.1234567,lon:127.9876543,nearbySchools:[{name:"test-school",meters:128}],
      anchor:{name:"test-home"},distance:9876,query:"test-query",day:"2050-01-01"}),card);
    if(row.phone)assert.ok(factValues(row).includes(row.phone));
  }
  assert.doesNotMatch(JSON.stringify(serviceShareFacts({...rows("care")[0],phone:"010-0000-0000"})),/010-/);
});

test("발급기·충전기는 평일과 공휴일, 정기 휴무, 동시 충전 대수를 구별한다",()=>{
  const kiosk=name=>rows("kiosk").find(r=>r.name===name);
  for(const name of ["롯데마트","이마트"]){
    const facts=factValues(kiosk(name));
    assert.ok(facts.includes("평일·공휴일 10:00–23:00"));
    assert.ok(facts.includes("매월 둘째·넷째 수요일 휴무"));
  }
  assert.ok(factValues(kiosk("오산시 보건소")).includes("공휴일 휴무"));
  assert.ok(factValues(kiosk("신장2동 행정복지센터")).includes("평일 09:00–18:00"));
  assert.ok(factValues(kiosk("오산시청 (내부)")).includes("평일·공휴일 24시간"));
  for(const row of rows("kiosk")){
    assert.ok(factValues(row).includes("등기사항증명서 발급 "+(row.documents.registry?"가능":"불가")));
    if(!row.hoursNote)assert.ok(factValues(row).includes("031-8036-8036"));
  }
  for(const row of rows("charger")){
    const [hours,hardware]=factValues(row);
    assert.equal(hours,row.hours.saturday?"평일·토·공휴일 05:00–23:00":"평일 09:00–18:00");
    assert.ok(hardware.includes("동시 충전 "+row.capacity+"대"));
    assert.equal(hardware.includes("공기 주입"),row.air);
    assert.equal(hardware.includes("휴대전화 충전"),row.mobile);
  }
});

test("도로·돌봄·대피·자동차검사 정보는 등록 범위와 이용 조건을 보존한다",()=>{
  for(const row of rows("inspection")){
    assert.deepEqual(factValues(row),[row.services.join("·"),row.hoursText,row.phone]);
  }
  for(const row of rows("grit")){
    assert.ok(factValues(row).includes("이 지점에 제설함 "+row.count+"개"));
    assert.match(factValues(row).join(" "),/현장/);
  }
  for(const row of rows("yellow")){
    const text=serviceShareFacts(row).facts.map(f=>f.label+" "+f.value).join(" ");
    assert.equal(text.includes("횡단보도"),row.crossingCoincident);
    assert.equal(text.includes("인근"),!!row.roads.length && !row.crossingCoincident);
    assert.doesNotMatch(text,/초등학교|직선|[0-9]m/);
  }
  assert.match(factValues(rows("ice")[0]).join(" "),/결빙·통제 여부는 별도로 확인/);
  assert.match(factValues(rows("shelter")[0]).join(" "),/출입구 개방 여부/);
  assert.match(factValues(rows("care")[0]).join(" "),/학년과 돌봄이 필요한 시간/);
});

const view=isolated("LocalServices.tsx",{
  "@/lib/local-services/share-facts":cards,
  "react/jsx-runtime":await import("react/jsx-runtime"),
  "@/lib/use-local-clock":{useLocalClock:()=>new Date("2027-01-02T03:00:00Z")},
  "@/lib/local-services/guide":guide,"@/lib/local-services/catalog":catalog,
  "@/lib/place-format":await import("../src/lib/place-format.ts"),
  "./SharePlace":{SharePlace:props=>{
    assert.deepEqual(Object.keys(props).sort(),["address","asOf","category","facts","id","kind","name"]);
    const original=rows(props.kind).find(r=>r.id===props.id || r.points?.some(p=>p.id===props.id));
    assert.ok(original);
    const {category,facts,asOf}=props;
    assert.deepEqual({category,facts,asOf},serviceShareFacts(original));
    return createElement("aside",null,JSON.stringify(props));
  }},
  "./PlaceDetails":{VisitLink:({children})=>createElement("a",null,children),OsaekPay:()=>null},
  "./ServiceLinks":{ServiceIcon:()=>null},"./services.module.css":{default:{}},
}).default;
function render(kind,point,props={}){
  const groups=list(kind),selected=findService(groups,point);
  const result={groups,markers:groups.flatMap(g=>g.markers),data:data[kind],selected,...props};
  return renderToStaticMarkup(createElement(view,{view:{kind,point},result}));
}

test("공유 정보는 날짜·출발지·검색어에 관계없이 같은 기기와 결빙 지점을 가리킨다",()=>{
  const anchor={name:"test-home",lat:37.1387,lon:127.0274};
  for(const kind of kinds){
    const groups=list(kind,{},anchor);
    const selected=groups.find(g=>g.items.length===2) ?? groups[0];
    const point=selected.markers.at(-1);
    const id=kind==="ice" ? point.id : selected.items.at(-1).id;
    const result={groups,selected,point,data:data[kind],anchor};
    const image=patch=>renderToStaticMarkup(createElement(view,{view:{kind,point:id,...patch},result}))
      .split("<aside>")[1].split("</aside>")[0];
    const card=image({});
    assert.ok(card.includes(id));
    assert.doesNotMatch(card,/test-home|37\.1387|127\.0274/);
    assert.equal(image({from:anchor,day:"2027-01-04",query:"test-query"}),card);
  }
});

test("학교에서 연 옐로카펫은 400m 내 등록 수와 시 전체 거리순을 구별한다",()=>{
  const schools=JSON.parse(read("../data/facilities.geojson")).features
    .filter(f=>f.properties.t==="school_official" && f.properties.n.endsWith("초등학교"))
    .map(f=>({name:f.properties.n,lon:f.geometry.coordinates[0],lat:f.geometry.coordinates[1]}));
  assert.equal(schools.length,27);
  function show(params,anchor=params.from,items=rows("yellow")) {
    const state={kind:"yellow",...params};
    const groups=serviceGroups(items,state,anchor);
    const result={groups,markers:groups.flatMap(g=>g.markers),anchor,
      data:data.yellow,selected:findService(groups,state.point)};
    return renderToStaticMarkup(createElement(view,{view:state,result})).replace(/<[^>]*>/g,"");
  }
  for(const from of schools){
    const expected=rows("yellow").filter(p=>p.nearbySchools.some(s=>s.name===from.name)).length;
    const text=show({from});
    assert.ok(text.includes(from.name+"에서 가까운 순 · 직선거리"),from.name);
    assert.ok(text.includes("직선 400m 이내에 등록된 옐로카펫은 "+(expected ? expected+"곳이에요." : "없어요.")),from.name);
    assert.ok(text.includes("오산시 전체 25곳"),from.name);
  }
  const from=schools.find(s=>s.name==="매홀초등학교");
  const search={from,query:"매홀로"};
  const match=show(search);
  assert.match(match,/검색 결과 중 매홀초등학교에서 직선 400m 이내에 등록된 옐로카펫은 1곳이에요/);
  assert.match(match,/검색 결과 1곳/);
  assert.doesNotMatch(match,/오산시 전체/);
  const point=list("yellow",search,from)[0].markers[0].id;
  assert.match(show({...search,point}),/매홀초등학교에서 직선 237m/);
  assert.equal(show({...search,point:undefined}),match);
  assert.match(show({from,query:"운산초등학교"}),/검색 결과 중 매홀초등학교에서 직선 400m 이내에 등록된 옐로카펫은 없어요.*검색 결과 3곳/);
  assert.match(show({from,query:""}),/오산시 전체 25곳/);
  assert.doesNotMatch(show({},{...from,name:"우리집"}),/이 학교에서/);
  assert.match(show({}),/초등학교 이름으로 검색/);
  // The count uses the same rounded metre distance as the visible list.
  const points=[400,401,null].map((m,i)=>({...rows("yellow")[i],lon:from.lon,
    lat:m==null ? null : from.lat+m*180/(6371000*Math.PI)}));
  assert.match(show({from},from,points),/옐로카펫은 1곳이에요.*오산시 전체 3곳/);
});

test("detail cards respect missing locations, ambiguous hours and safe public actions",()=>{
  const unknown={...rows("kiosk")[0],lat:null,lon:null,coordinateBasis:"none"};
  const [unmapped]=serviceGroups([unknown],{kind:"kiosk"});
  const kiosk=render("kiosk",unknown.id,{selected:unmapped});
  assert.doesNotMatch(kiosk,/길찾기/);
  assert.match(kiosk,/설치 위치/);
  const office=list("charger",{query:"오산시청"})[0];
  for(const machine of office.items){
    const html=render("charger",machine.id,{anchor:{name:"test-home"},selected:{...office,distance:123}});
    assert.ok(html.includes('data-facility="'+machine.id+'"') && html.includes(machine.detail));
    assert.match(html,/test-home에서 직선/);
    assert.match(html,/방문 전 운영시간/);
    assert.doesNotMatch(html,/00:00–00:00/);
    assert.match(html,/교통약자 이동지원/);
    assert.doesNotMatch(html.split("<aside>")[1].split("</aside>")[0],/test-home|123m|거리/);
  }
  const shelter=render("shelter",rows("shelter")[0].id);
  assert.match(shelter,/지진/);
  assert.match(shelter,/www\.safekorea\.go\.kr/);
  assert.doesNotMatch(shelter,/길찾기|현재 개방 중/);
  assert.match(render("care",rows("care")[0].id),/www\.gov\.kr\/portal\/onestopSvc\/alltowncare/);
  assert.match(render("inspection",rows("inspection")[0].id),/www\.car365\.go\.kr/);
  assert.match(render("yellow",rows("yellow").find(r=>r.crossingCoincident).id),/횡단보도와 같은 위치/);
  assert.doesNotMatch(render("yellow",rows("yellow").find(r=>r.crossingNearby&&!r.crossingCoincident).id),/횡단보도와 같은 위치/);
  assert.match(render("ice",rows("ice")[0].points[0].id),/과거/);
  assert.match(render("grit","missing-point"),/시설 목록/);
  assert.match(render("grit",undefined,{error:true,data:undefined}),/다시 시도/);
});

test("stale imports, a failed first visit, re-entry and manual retry never expose a different list",async()=>{
  const state=[],requests=[];
  let cursor,previous,cleanup;
  const react={
    useState(initial){
      const index=cursor++;
      if(index===state.length)state.push(initial);
      return [state[index],v=>{state[index]=typeof v==="function"?v(state[index]):v}];
    },
    useMemo:fn=>fn(),
    useEffect(fn,deps){
      if(previous && previous.every((v,i)=>Object.is(v,deps[i])))return;
      cleanup?.();
      previous=deps;
      cleanup=fn();
    },
  };
  const {useServices:runHook}=isolated("useServices.ts",{react,"@/lib/local-services/catalog":{
    ...catalog,loadCatalog:kind=>new Promise((resolve,reject)=>requests.push({kind,ok:()=>resolve(data[kind]),reject})),
  }});
  const visit=(kind,patch={})=>{cursor=0;return runHook(kind?{kind,...patch}:undefined,rows("kiosk")[0])};
  assert.equal(visit(undefined).data,undefined);
  assert.equal(requests.length,0);
  visit("care");
  visit("ice");
  requests[1].reject(Error("offline"));
  requests[0].ok();
  await Promise.resolve();
  assert.equal(visit("ice").error,true);
  assert.equal(visit("care").data,undefined);
  requests[2].ok();
  await Promise.resolve();
  assert.equal(visit("care").data.kind,"care");
  assert.equal(visit("ice").data,undefined);
  requests[3].ok();
  await Promise.resolve();
  const from=rows("ice")[0].points[1],current=visit("ice",{from,point:from.id});
  assert.equal(current.error,false);
  assert.equal(current.point.id,from.id);
  assert.equal(current.selected.distance,0);
  visit("yellow");
  requests[4].reject(Error("offline"));
  await Promise.resolve();
  visit("yellow").retry();
  assert.equal(visit("yellow").error,false);
  requests[5].ok();
  await Promise.resolve();
  assert.equal(visit("yellow").data.kind,"yellow");
  visit("yellow",{query:"초등학교"});
  assert.deepEqual(requests.map(r=>r.kind),["care","ice","care","ice","yellow","yellow"]);
  cleanup?.();
});
