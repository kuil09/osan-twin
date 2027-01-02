// node --experimental-strip-types --test scripts/check-public-tools.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";

const src=new URL("../src/",import.meta.url);
registerHooks({
  resolve(name,context,next) {
    if (!context.parentURL?.startsWith(src.href) || !(name.startsWith("@/") || name.startsWith("."))) return next(name,context);
    const url=name.startsWith("@/") ? new URL(name.slice(2),src) : new URL(name,context.parentURL);
    if (url.pathname.endsWith(".json")) return {url:url.href,shortCircuit:true,importAttributes:{type:"json"}};
    return next(url.href+".ts",context);
  },
});
const {publicTools,publicReader}=await import("../src/lib/public-tools.ts");
const {serviceInfo,serviceRoute}=await import("../src/lib/local-services/guide.ts");
const {shareHref}=await import("../src/lib/share.ts");
const {GET}=await import("../src/app/api/station-times/route.ts");
const invoke=tools=>Object.fromEntries(tools.map(t=>[t.name,t.execute]));
const now=Date.parse("2027-01-01T00:05:00+09:00");

test("llms index starts with H1 and abstract, using first-party public links",()=>{
  const doc=readFileSync(new URL("../public/llms.txt",import.meta.url),"utf8");
  assert.match(doc,/^# 오산 트윈\n\n> /);
  assert.ok(doc.includes("## 교통"));
  assert.ok(doc.includes("https://osan-twin.vercel.app/?place=공개코드"));
  const links=Array.from(doc.matchAll(/\]\(([^)]*)\)/g),m=>new URL(m[1]));
  assert.equal(doc.match(/^- \[[^\]\n]+\]\([^)]+\)$/gm)?.length,links.length);
  const allow=[
    "/", "/?place="+new URL(shareHref({kind:"site",id:"osan-station"})).searchParams.get("place"),
    "/#benefits","/#jobs","/#calendar","/#calendar/periods","/#rentals","/#osaek-pay","/market/osaek",
    "/#services","/#services/kiosk","/#services/shelter","/#services/charger","/#services/ice",
    "/#services/grit","/#services/yellow","/#services/care","/#services/inspection",
    "/#schools","/#academies","/#site-osan-station","/#traffic","/#cctv/osan-ic","/#cctv/stadium","/#cctv/unam",
    "/#civic","/#videos","/sources","/webmcp.md","/api/calendar","/api/events","/api/jobs","/api/municipal","/api/live",
    "/api/osaek-pay","/api/school-meals?school=7679089","/api/school-calendar?school=7679089",
    "/api/school-classes?school=7679089&week=0","/api/academies","/api/bus-stops",
    "/api/arrivals?stationId=223000268&only=timetable","/api/station-times?line=metro&direction=up&day=today",
    "/api/traffic",
  ];
  assert.deepEqual(links.map(u=>u.href).sort(),allow.map(s=>"https://osan-twin.vercel.app"+s).sort());
  for (const url of links.filter(u=>u.pathname.startsWith("/api/"))) {
    assert.ok(readFileSync(new URL("app"+url.pathname+"/route.ts",src),"utf8").includes("GET"),url.pathname);
  }
  const help=readFileSync(new URL("../public/webmcp.md",import.meta.url),"utf8");
  const examples=[...help.matchAll(/^- `(osan_\w+)`[^\n`]+`(\{[^`]*\})`/gm)];
  const tools=publicTools();
  assert.deepEqual(examples.map(m=>m[1]).sort(),tools.map(t=>t.name).sort());
  for(const [,name,sample] of examples) {
    const input=JSON.parse(sample);
    const schema=tools.find(t=>t.name===name).inputSchema;
    for (const key of schema.required) assert.ok(input[key],name+"."+key);
    for (const [key,value] of Object.entries(input)) {
      const field=schema.properties[key];
      assert.equal(typeof value,field.type);
      if (field.enum) assert.ok(field.enum.includes(value));
      if (field.pattern) assert.match(value,new RegExp(field.pattern));
      if (field.maxLength) assert.ok(value.length<=field.maxLength);
    }
  }
});

test("unknown fields, private context, invalid dates, and URL-shaped IDs cannot make network calls",async()=>{
  let calls=0;
  const tools=invoke(publicTools(()=>{calls++;throw new Error()}));
  for (const f of Object.values(tools)) {
    assert.equal((await f({lat:37.12,lon:127})).status,"invalid");
    assert.equal((await f(JSON.parse('{"__proto__":{"lat":37}}'))).status,"invalid");
  }
  for(const invalid of ["0","123456&only=live","../home","https://example.org",null,{},[]])
    assert.equal((await tools.osan_bus_schedule({stationId:invalid})).status,"invalid");
  assert.equal((await tools.osan_calendar({date:"2027-02-29"})).status,"invalid");
  assert.equal((await tools.osan_public_places({query:"  "})).status,"invalid");
  assert.equal((await tools.osan_station_departures({direction:"east",line:"metro"})).status,"invalid");
  assert.equal(calls,0);
});

test("stop names stay local, empty data and errors are separate, aborted clients share one public request",async t=>{
  const calls=[];
  let resolve;
  const pending=new Promise(done=>{resolve=done});
  t.mock.method(globalThis,"fetch",async(url,init)=>{
    calls.push(url);
    assert.equal(init.credentials,"omit");assert.equal(init.referrerPolicy,"no-referrer");
    assert.equal(init.redirect,"error");
    if (url==="/api/bus-stops")return pending;
    throw Error("private upstream detail");
  });
  const tools=invoke(publicTools());
  assert.equal(calls.length,0);
  const a=new AbortController();
  const cancel=assert.rejects(tools.osan_find_stops({query:"정류장"},{signal:a.signal}),{name:"AbortError"});
  const rows=tools.osan_find_stops({query:"테스트 정류장"});
  a.abort();
  resolve(Response.json({collected_at:"2026-12-31",stops:Array.from({length:21},(_,i)=>({
    station_id:String(200000+i), name:"테스트정류장",routes:[],latitude:37,secret:"private",
  }))}));
  await cancel;
  const result=await rows;
  assert.equal(result.total,21);
  assert.equal(result.items.length,20);
  assert.doesNotMatch(JSON.stringify(result),/latitude|private/);
  assert.equal((await tools.osan_find_stops({query:"다른곳"})).status,"empty");
  assert.equal((await tools.osan_bus_schedule({stationId:"999999"})).status,"invalid");
  assert.deepEqual(calls,["/api/bus-stops"]);
  const error=await tools.osan_public_places({query:"오산시청"});
  assert.equal(error.status,"unavailable");
  assert.doesNotMatch(JSON.stringify(error),/private/);
  assert.equal(calls.at(-1),"/api/municipal");
});

test("public station API preserves the actual and operating dates, and upcoming times follow the Korean holiday",async t=>{
  t.mock.timers.enable({apis:["Date"],now});
  const lookup=q=>GET(new Request("https://example.org/api/station-times"+q));
  for (const q of ["?line=private","?direction=east","?day=tuesday"]) assert.equal(lookup(q).status,400);
  const jan=await lookup("?line=metro&direction=up&day=today").json();
  assert.equal(jan.realtime,false);
  assert.equal(jan.validUntil,Date.parse("2027-01-02T00:00:00+09:00"));
  assert.equal(jan.rows[0].time,"00:20");
  assert.equal(jan.rows[0].date,"2027-01-01");
  assert.equal(jan.rows[0].serviceDate,"2026-12-31");
  assert.equal(jan.type,"일·공휴일");
  assert.equal((await lookup("?day=tomorrow").json()).type,"토요일");
  const {osan_station_departures:departures}=invoke(publicTools(async()=>jan));
  const input={line:"metro",direction:"up"};
  assert.equal((await departures(input)).items[0].time,"00:20");
  t.mock.timers.tick(16*60_000);
  assert.equal((await departures(input)).items[0].time,"05:41");
  t.mock.timers.tick(DAY);
  assert.equal((await departures(input)).status,"unavailable");
});
const DAY=86400_000;

test("오산역 오늘·내일 시간표의 WebMCP 캐시가 한국 자정에 함께 바뀐다",async t=>{
  const midnight=Date.parse("2027-01-01T00:00:00+09:00");
  t.mock.timers.enable({apis:["Date"],now:midnight-1500});
  const calls=[];
  t.mock.method(globalThis,"fetch",async url=>{
    const response=GET(new Request("https://example.org"+url));
    calls.push(response);
    return response;
  });
  const {osan_station_departures:departures}=invoke(publicTools());
  const read=day=>departures({line:"metro",direction:"up",day});
  const first=async day=>(await read(day)).items[0];
  assert.equal((await first("today")).serviceDate,"2026-12-31");
  assert.equal((await first("tomorrow")).serviceDate,"2027-01-01");
  t.mock.timers.tick(1499);
  assert.equal((await read("today")).status,"ok");
  assert.equal(calls.length,2);
  assert.ok(calls.every(r=>r.headers.get("Cache-Control")==="no-store"));
  t.mock.timers.tick(1);
  const today=await read("today");
  assert.equal(today.status,"ok");
  assert.match(today.note,/2027-01-01 일·공휴일/);
  const {date,time,serviceDate}=today.items[0];
  assert.deepEqual([date,time,serviceDate],["2027-01-01","00:02","2026-12-31"]);
  assert.equal((await first("tomorrow")).serviceDate,"2027-01-02");
  assert.equal(calls.length,4);
});

test("전날 요청한 시간표가 자정 뒤에 오면 동시 조회를 한 번만 다시 읽는다",async t=>{
  const midnight=Date.parse("2027-01-01T00:00:00+09:00");
  t.mock.timers.enable({apis:["Date"],now:midnight-500});
  let calls=0;
  t.mock.method(globalThis,"fetch",async url=>{
    calls++;
    return GET(new Request("https://example.org"+url));
  });
  const {osan_station_departures:departures}=invoke(publicTools());
  const read=()=>departures({line:"metro",direction:"up"});
  const pending=Promise.all(Array.from({length:10},read));
  t.mock.timers.tick(501);
  const rows=await pending;
  assert.ok(rows.every(row=>row.status==="ok" && row.items[0].time==="00:02" && row.note.includes("2027-01-01")));
  assert.equal((await read()).status,"ok");
  assert.equal(calls,2);
});

test("만료본 재수신과 재조회 실패는 재시도를 멈추고 Retry-After를 지킨다",async t=>{
  t.mock.timers.enable({apis:["Date"],now});
  for(const status of [200,429,503]){
    const start=Date.now();
    let calls=0;
    t.mock.method(globalThis,"fetch",async url=>{
      calls++;
      if(calls===1 || (calls===2 && status===200)) return Response.json({validUntil:start+1});
      if(calls===2) return new Response(null,{status,headers:{"Retry-After":
        status===429 ? "90" : new Date(start+90_000).toUTCString()}});
      return GET(new Request("https://example.org"+url));
    });
    const {osan_station_departures:departures}=invoke(publicTools());
    const read=()=>departures({line:"metro",direction:"up"});
    const pending=read();
    t.mock.timers.tick(1000);
    assert.equal((await pending).status,"unavailable");
    const until=start+(status===200 ? 31_000 : status===429 ? 91_000 : 90_000);
    t.mock.timers.tick(until-Date.now()-1);
    assert.equal((await read()).status,"unavailable");
    assert.equal(calls,2);
    t.mock.timers.tick(1);
    assert.equal((await read()).status,"ok");
    assert.equal(calls,3);
  }
});

test("다른 정류장 조회로 캐시가 가득 차도 시간표의 Retry-After를 유지한다",async t=>{
  t.mock.timers.enable({apis:["Date"],now});
  let calls=0;
  const station="/api/station-times?line=train&direction=up&day=today";
  t.mock.method(globalThis,"fetch",async url=>{
    if(url===station && ++calls===1) return new Response(null,{status:429,headers:{"Retry-After":"90"}});
    return Response.json({});
  });
  const read=publicReader();
  await assert.rejects(read(station,30));
  for(let i=0;i<24;i++) await read("/api/arrivals?only=timetable&stationId="+(200000+i),3600);
  t.mock.timers.tick(89_999);
  await assert.rejects(read(station,30));
  assert.equal(calls,1);
  t.mock.timers.tick(1);
  await read(station,30);
  assert.equal(calls,2);
});

test("a cached road reading over ten minutes old never produces a free-flow assessment",async t=>{
  t.mock.timers.enable({apis:["Date"],now});
  const data={fetchedAt:new Date(now-599_999).toISOString(),stale:false,unavailable:false,roads:[{road:"경기대로",speed:41}]};
  const {osan_traffic:traffic}=invoke(publicTools(async()=>data));
  assert.equal((await traffic({})).items[0].condition,"원활");
  t.mock.timers.tick(1);
  assert.deepEqual((await traffic({})).items,[]);
  assert.equal((await traffic({})).status,"unavailable");
});

test("city services query all public rows locally and limit only the response",async t=>{
  let calls=0;
  const unexpected=async()=>{calls++;throw Error("unexpected request")};
  t.mock.method(globalThis,"fetch",unexpected);
  const tool=publicTools(unexpected).find(t=>t.name==="osan_local_services");
  const find=tool.execute;
  assert.deepEqual(tool.inputSchema.required,["kind"]);
  const groups={kiosk:"kiosks",shelter:"shelters",charger:"chargers",ice:"ice",grit:"grit",
    yellow:"yellow",care:"care",inspection:"inspections"};
  assert.deepEqual(tool.inputSchema.properties.kind.enum,Object.keys(groups));
  assert.deepEqual(Object.keys(serviceInfo).sort(),Object.keys(groups).sort());
  const datasets=Object.assign({},...["civic","daily","street"].map(file=>
    JSON.parse(readFileSync(new URL("lib/local-services/"+file+".json",src),"utf8"))));
  for(const [kind,key] of Object.entries(groups)) {
    const rows=datasets[key];
    const result=await find({kind});
    assert.equal(result.status,"ok",kind);
    assert.equal(result.total,rows.length);
    assert.equal(result.items.length,Math.min(20,rows.length));
    assert.equal(result.url,"https://osan-twin.vercel.app/#services/"+kind);
    assert.equal(serviceRoute(new URL(result.url).hash),kind);
    const facts=({name,address,asOf})=>({name,address,asOf});
    assert.deepEqual(result.items.map(facts),rows.slice(0,20).map(facts));
    assert.doesNotMatch(JSON.stringify(result),/"(?:id|lat|lon|coordinates|points|roadAngle|home|person|operatorName|crossingNearby|crossingDistanceM)"/);
    const last=rows.at(-1);
    const found=await find({kind,query:last.name});
    assert.ok(found.items.some(r=>r.name===last.name),kind);
    assert.equal(found.url,result.url);
  }
  for(const input of [{},{kind:"mobility"},{kind:"../civic.json"},{kind:"shelter",lat:37},
    {kind:"care",home:"private"},{kind:"care",query:" "},{kind:"care",query:"a".repeat(49)}])
    assert.equal((await find(input)).status,"invalid");
  const empty=await find({kind:"care",query:"private-test-home"});
  assert.equal(empty.status,"empty");
  assert.doesNotMatch(JSON.stringify(empty),/private-test-home/);
  assert.equal(calls,0);
});

test("service hours, registration and risks keep distinct meanings across the eight categories",async()=>{
  const {osan_local_services:find}=invoke(publicTools());
  const kiosk=await find({kind:"kiosk",query:"성호대로 141"});
  assert.equal(kiosk.total,2);
  assert.equal(new Set(kiosk.items.map(r=>r.detail)).size,2);
  assert.ok(kiosk.items.every(r=>r.hours.sunday===null && typeof r.registry==="boolean"));
  const chargers=await find({kind:"charger",query:"오산 시청"});
  assert.equal(chargers.total,2);
  assert.deepEqual((await find({kind:"charger",query:"경기도 오산시 청학로236"})).items.map(r=>r.name),["오산대역"]);
  assert.ok(chargers.items.every(r=>r.hours.holiday===null && r.hours.saturday===null && r.capacity>0));
  const shelter=await find({kind:"shelter"});
  assert.match(shelter.note,/재난 안내/);
  assert.ok(shelter.items.every(r=>r.lookupUrl.startsWith("https://www.safekorea.go.kr/")));
  const ice=await find({kind:"ice"});
  assert.match(ice.note,/이력/);
  assert.ok(ice.items.every(r=>r.lengthM>0));
  const grit=await find({kind:"grit"});
  assert.match(grit.note,/잔량/);
  assert.ok(grit.items.every(r=>r.count>0));
  const yellow=await find({kind:"yellow",query:"매홀초"});
  assert.equal(yellow.total,1);
  assert.equal(yellow.items[0].crossingCoincident,true);
  assert.equal(yellow.items[0].address,"경기도 오산시 수청동 542");
  assert.deepEqual(yellow.items[0].nearbySchools,[{name:"매홀초등학교",meters:237}]);
  assert.deepEqual(yellow.items,(await find({kind:"yellow",query:"매홀로"})).items);
  const wondang=await find({kind:"yellow",query:"원당초"});
  assert.equal(wondang.total,1);
  assert.equal(wondang.items[0].crossingCoincident,undefined);
  assert.doesNotMatch(wondang.items[0].name,/매홀|원당초/);
  const care=await find({kind:"care"});
  assert.match(care.note,/정원/);
  assert.ok(care.items.every(r=>r.capacity>0 && /^(031|070)-/.test(r.phone)));
  const inspection=await find({kind:"inspection"});
  assert.match(inspection.note,/검사소에 문의/);
  assert.ok(inspection.items.every(r=>r.services.includes("정기검사") &&
    !r.services.includes("종합검사") && !r.bookingUrl && r.hoursText));
});

test("CCTV links are stable, public and independent of live traffic or player credentials",async()=>{
  const {osan_cctv:camera}=invoke(publicTools(()=>{throw Error("should not fetch")}));
  const all=await camera({});
  const points=JSON.parse(readFileSync(new URL("lib/map/traffic-cameras.json",src),"utf8"));
  assert.equal(all.total,points.items.length);
  assert.deepEqual(all.items.map(i=>i.url),points.items.slice(0,20).map(c=>"https://osan-twin.vercel.app/#cctv/"+c.slug));
  assert.equal((await camera({query:"운암 교차로"})).items[0].url,"https://osan-twin.vercel.app/#cctv/unam");
  assert.equal((await camera({query:"공개되지 않은 지점"})).status,"empty");
  assert.doesNotMatch(JSON.stringify(all),/viewer|stream|\.m3u8|lat|lon|mylink/);
});
test("pay directory search and job eligibility dates stay local, limited and qualified",async t=>{
  t.mock.timers.enable({apis:["Date"],now});
  const calls=[];
  const job={title:"기술 담당",employer:"시설관리",start:"2026-12-31",end:"2027-01-01T00:07",
    posted:"2026-12-30",category:"공공",url:"https://www.osan.go.kr/",phone:"private"};
  const search=invoke(publicTools(async url=>{
    calls.push(url);
    if(url==="/api/osaek-pay") return {asOf:"2026-12-31",stale:false,archived:false,
      items:Array.from({length:21},(_,i)=>({name:"원동맑은약국"+i,industry:"약국",address:"오산로 "+i,legal:"원동",
        point:{lat:37,lon:127,dong:"대원1동",complex:"private"}}))};
    if(url==="/api/jobs") return {partial:true,checkedAt:"2027-01-01T00:05:00+09:00",jobaba:{date:"2026-12-29"},items:[
      {...job,id:"past",end:"2026-12-31"}, {...job,id:"open"}, {...job,id:"open"},
      {...job,id:"next",start:"2027-01-03",end:"2027-01-07",posted:undefined,jobaba:{date:"2026-12-31"}},
    ]};
    throw Error("private");
  }));
  const pay=await search.osan_osaek_pay({query:"원동 약국"});
  assert.equal(pay.total,21);
  assert.equal(pay.items.length,20);
  assert.ok(pay.items.every(i=>i.stale && i.asOf==="2026-12-31"));
  assert.doesNotMatch(JSON.stringify(pay),/private|point|lat|lon/);
  const jobs=await search.osan_jobs({query:"기술",category:"공공"});
  assert.equal(jobs.total,2);
  assert.equal(jobs.items[1].jobabaDate,"2026-12-31");
  assert.equal(jobs.items[1].checkedAt,null);
  assert.equal(jobs.items[1].posted,undefined);
  assert.match(jobs.note,/일부/);
  assert.doesNotMatch(JSON.stringify(jobs),/private|phone/);
  assert.equal((await search.osan_jobs({category:"기타"})).status,"invalid");
  t.mock.timers.tick(2*60_000);
  assert.equal((await search.osan_jobs({})).total,1);
  assert.equal((await search.osan_jobs({category:"민간"})).status,"unavailable");
  assert.deepEqual(calls,["/api/osaek-pay","/api/jobs","/api/jobs","/api/jobs"]);
});
test("public queries coalesce transient failures for 30 seconds and recover",async t=>{
  t.mock.timers.enable({apis:["Date"],now});
  let calls=0;
  t.mock.method(globalThis,"fetch",async()=>{
    if(++calls===1) return new Response(null,{status:429});
    return Response.json({facilities:[],parks:[{id:"goindol-park",name:"고인돌공원",aliases:["세교고인돌공원"],
      referenceDate:"2026-12-15",checkedAt:"2026-12-31",phone:"공원관리",lon:127}]});
  });
  const find=()=>places({query:"세교 고인돌"});
  const {osan_public_places:places}=invoke(publicTools());
  assert.ok((await Promise.all(Array.from({length:50},find))).every(v=>v.status==="unavailable"));
  t.mock.timers.tick(29_999);
  assert.equal((await find()).status,"unavailable");
  assert.equal(calls,1);
  t.mock.timers.tick(1);
  const [p]=(await find()).items;
  assert.equal(p.phone,"공원관리");
  assert.equal(p.asOf,"2026-12-15");
  assert.equal(p.checkedAt,"2026-12-31");
  assert.equal(p.lon,undefined);
  assert.equal(calls,2);
});

test("WebMCP는 잡아바 개별 조회 시각을 구분하고 서버 만료 시각에 다시 읽는다",async t=>{
  t.mock.timers.enable({apis:["Date"],now});
  let calls=0;
  t.mock.method(globalThis,"fetch",async()=>{
    calls++;
    const checkedAt=new Date(Date.now()).toISOString();
    const item={title:"일자리",employer:"오산",category:"민간",start:"2027-01-01",end:"2027-01-30",url:"https://job.gg.go.kr/"};
    return Response.json({partial:false,checkedAt,validUntil:Date.now()+15000,items:[
      {...item,id:"fresh",jobaba:{date:"2027-01-01",checkedAt}},
      {...item,id:"review",jobaba:{date:"2026-12-31"}},
    ]});
  });
  const {osan_jobs:jobs}=invoke(publicTools());
  const a=await jobs({});
  assert.equal(a.items.find(i=>i.jobabaDate==="2027-01-01").checkedAt,new Date(now).toISOString());
  assert.equal(a.items.find(i=>i.jobabaDate==="2026-12-31").checkedAt,null);
  t.mock.timers.tick(14999);
  await jobs({});
  assert.equal(calls,1);
  t.mock.timers.tick(1);
  await jobs({});
  assert.equal(calls,2);
});

test("오색전 당일 검토본은 이전 명부가 아니며 만료 뒤에 새 명부를 읽는다",async t=>{
  t.mock.timers.enable({apis:["Date"],now});
  let calls=0;
  t.mock.method(globalThis,"fetch",async url=>{
    assert.equal(url,"/api/osaek-pay");
    return Response.json({asOf:"2027-01-01",archived:true,stale:false,validUntil:Date.now()+60_000,
      items:[{name:"원동약국"+ ++calls,industry:"약국",address:"오산로 33",legal:"원동"}]});
  });
  const directory=invoke(publicTools()).osan_osaek_pay;
  const first=await directory({query:"약국"});
  assert.equal(first.items[0].stale,false);
  assert.match(JSON.stringify(first),/당일 검토본/);
  t.mock.timers.tick(59_999);
  assert.equal((await directory({query:"원동"})).items[0].name,"원동약국1");
  t.mock.timers.tick(1);
  assert.equal((await directory({query:"약국"})).items[0].name,"원동약국2");
  assert.equal(calls,2);
});
