// Offline checks. Fake server cache, key provider and fetch. No API requests.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import ts from "typescript";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";

const src = new URL("../src/",import.meta.url);
const mock = code => ({url:"data:text/javascript," + encodeURIComponent(code),shortCircuit:true});
registerHooks({
  resolve(id, ctx, next) {
    if (!ctx.parentURL?.startsWith(src.href)) return next(id,ctx);
    if (id === "node:fs/promises") return mock(
      "import * as fs from 'node:fs/promises'; export const readFile=(p,enc)=>p.startsWith('/tmp/')?JSON.stringify(globalThis.fixture):fs.readFile(p,enc);export const mkdir=()=>{};export const writeFile=()=>{};");
    if (id === "@/lib/live/keys") return mock("export const gbisKey=()=>''");
    if (id.endsWith(".css")) return mock("export default {}");
    if (id === "next/image") return mock("export default ()=>null");
    if (id.endsWith(".json")) return {...next(id,ctx),importAttributes:{type:"json"}};
    if (id.startsWith("@/")) return next(new URL(id.slice(2)+".ts",src).href,ctx);
    if (id.startsWith(".")) return next(id+(id==="./SharePlace"?".tsx":".ts"),ctx);
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if (!url.endsWith(".tsx")) return next(url,ctx);
    const source = ts.transpileModule(readFileSync(new URL(url),"utf8"),{
      compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX},
    }).outputText;
    return {format:"module",source,shortCircuit:true};
  },
});
const { getBusFeed } = await import("../src/lib/live/buses.ts");
const { platformRoutes,BusPanel } = await import("../src/components/BusPanel.tsx");
const { loadRelayStops } = await import("../src/lib/osan-stops.ts");
const { busProxyBase } = await import("../src/lib/live/proxy.ts");
const H19="GGB241318008", H17="GGB241317012";
const at = ms => new Date(Date.now()-ms).toISOString();
const snapshot = ids => getBusFeed({routeIds:ids,snapshot:true});

test("#53 오래된 다른 노선이 최신 노선을 숨기지 않으며 빈 선택은 전체 목록으로 확대되지 않는다", async t => {
  t.mock.method(globalThis,"fetch",()=>assert.fail("no live calls"));
  const now = Date.now();
  t.mock.method(Date,"now",()=>now);
  globalThis.fixture={mode:"live",collected_at:at(4000000),
    routes:{[H19]:{fetchedAt:at(5000),stale:false,refreshSeconds:120},[H17]:{fetchedAt:at(4000000),stale:false,refreshSeconds:120}},
    buses:[{route_id:H19,collected_at:at(5000)},{route_id:H17,collected_at:at(4000000)}]};
  const results = await Promise.all([[H19],[H19,H17],[H19,H19]].map(snapshot));
  for(const feed of results){
    assert.deepEqual(feed.buses.map(b=>b.route_id),[H19]);
    assert.deepEqual([feed.age_seconds,feed.stale,feed.hide_positions],[5,false,false]);
  }
  assert.equal(results[0].stale_routes,0);
  assert.equal(results[1].stale_routes,1);
  for(const ids of [[H17],["unknown"],[]]){
    const feed=await snapshot(ids);
    assert.deepEqual(feed.buses,[]);
    assert.equal(feed.hide_positions,true);
  }
  assert.equal((await getBusFeed({routeId:H19,snapshot:true})).age_seconds,5);
});

test("#12 승강장을 바꾸면 지도 요청도 해당 정류장의 마을버스 우선 3개 이하로 전환", async () => {
  const {stops} = await loadRelayStops();
  const stop = id => stops.find(s=>s.station_id===id);
  assert.deepEqual(platformRoutes(stop("223000029")),["GGB241318001","GGB241489008","GGB241285010"]);
  assert.deepEqual(platformRoutes(stop("223000266")),[H17,"GGB223000107","GGB223000019"]);
  for(const s of stops){
    const ids = platformRoutes(s);
    assert.ok(ids.length<=3 && ids.every(id=>s.routes.some(r=>r.id===id)));
    assert.equal(ids.filter(id=>s.routes.find(r=>r.id===id).is_village).length,
      Math.min(3,s.routes.filter(r=>r.is_village).length));
  }
  const station = {...stop("223000266"),dist_m:117,direction:"문화예술회관"};
  for(const status of ["ok","limited","unavailable","stale"]) {
    const html=renderToStaticMarkup(createElement(BusPanel,{stop:station,data:{
      arrivalStatus:status,arrivals:[],routes:[{route_no:"32",id:"foo",first:"05:00",origin:"기점",destination:"종점"}],
      timetableUrl:"https://gbis.go.kr/gbis2014/schBus.action",scheduleDay:"평일",
    }}));
    assert.match(html,/문화예술회관 방향/);
    assert.match(html,/경기버스에서 도착 시간 보기/);
    assert.match(html,/기점 출발/);
    assert.doesNotMatch(html,/한도|갱신 지연|곧 도착/);
  }
});

test("자동 중계는 정해진 운영 도메인에만 적용하고, 지역 요청을 병합한다",async t=>{
  delete process.env.DATA_PROXY_BASE;
  process.env.VERCEL_ENV="production";
  assert.equal(busProxyBase("localhost"),"");
  assert.equal(busProxyBase("preview.vercel.app"),"");
  assert.match(busProxyBase("osan-twin.vercel.app"),/workers\.dev$/);
  process.env.DATA_PROXY_BASE="";
  assert.equal(busProxyBase("osan-twin.vercel.app"),"");
  process.env.DATA_PROXY_BASE="https://fixture.invalid";
  delete process.env.OSAN_DISABLE_LIVE_BUSES;
  delete process.env.OSAN_LIVE_BUSES;
  let calls=0;
  t.mock.method(globalThis,"fetch",async url=>{
    assert.equal(new URL(url).hostname,"fixture.invalid");
    calls++;
    return Response.json({response:{msgHeader:{resultCode:4}}});
  });
  const query = host=>getBusFeed({host,routeIds:[H17]});
  await query("localhost");
  assert.equal(calls,0);
  await Promise.all(Array.from({length:8},()=>query("osan-twin.vercel.app")));
  assert.equal(calls,1);
});

test("TAGO 점검 중에도 경유 마을버스를 조회하며 서로 다른 동시 요청도 잃지 않는다", async t=>{
  process.env.DATA_PROXY_BASE="https://fixture.invalid";
  delete process.env.OSAN_DISABLE_LIVE_BUSES;
  delete process.env.OSAN_LIVE_BUSES;
  const hits=[];
  t.mock.method(globalThis,"fetch", async url=>{
    const {pathname,searchParams}=new URL(url);
    hits.push(searchParams.get("routeId"));
    if (pathname.startsWith("/tago/")) return new Response("",{status:503,headers:{"Retry-After":"60"}});
    return Response.json({response:{msgHeader:{resultCode:4}}});
  });
  const get=routeIds=>getBusFeed({host:"example.org",routeIds});
  await Promise.all([get(["GGB223000107","GGB241489008"]),get(["GGB241318001"])]);
  assert.deepEqual(hits.sort(),["241318001","241489008","GGB223000107"]);
  await get(["GGB223000107","GGB241285010"]);
  assert.equal(hits.length,4);
  assert.equal(hits[3],"241285010");
});

const [ta,tb,tc,td]=["GGB223000008","GGB223000010","GGB223000099","GGB223000105"];
const tagoData={response:{header:{resultCode:"00"},body:{items:{item:{gpslati:37.15,gpslong:127.07}}}}};
const tagoRow=(routeId,ageSeconds=0)=>({routeId,status:200,fetchedAt:at(ageSeconds*1000),ageSeconds,data:tagoData});
const tagoSingle=(seconds=60)=>Response.json(tagoData,{headers:{"X-Fetched-At":at(0),"X-TAGO-Refresh-Seconds":String(seconds)}});

async function tagoFixture(t,name,reply){
  const {getBusFeed:feed}=await import("../src/lib/live/buses.ts?tago-"+name);
  process.env.DATA_PROXY_BASE="https://fixture.invalid";
  delete process.env.OSAN_DISABLE_LIVE_BUSES;
  delete process.env.OSAN_LIVE_BUSES;
  globalThis.fixture={};
  const start=Date.parse("2027-01-02T08:00:00+09:00");
  let now=start;
  t.mock.method(Date,"now",()=>now);
  const calls=[];
  t.mock.method(globalThis,"fetch",async url=>{
    const {hostname,pathname,searchParams}=new URL(url);
    const ids=searchParams.get("routeIds")??searchParams.get("routeId");
    calls.push([pathname,ids]);
    assert.equal(hostname,"fixture.invalid");
    if(pathname==="/gbis/location")return Response.json({response:{msgHeader:{resultCode:4}}},{headers:{"X-Fetched-At":at(0)}});
    return reply(ids);
  });
  return {calls,clock:ms=>{now=start+ms;},get:ids=>feed({host:"example.org",...(Array.isArray(ids)?{routeIds:ids}:{routeId:ids})})};
}

test("#191 TAGO 단일·일괄 429와 503은 더 긴 대기를 지키며 GBIS를 막지 않는다",async t=>{
  const slow=Promise.withResolvers(),started=Promise.withResolvers();
  let hits=0;
  const {calls,clock,get}=await tagoFixture(t,"hold",()=>{
    if(++hits===1){started.resolve();return slow.promise;}
    if(hits===2)return new Response("",{status:429,headers:{"Retry-After":"145"}});
    if(hits===3)return new Response("",{status:429,headers:{"Retry-After":new Date(Date.now()+81000).toUTCString()}});
    if(hits===4)return new Response("",{status:503,headers:{"Retry-After":"not a date"}});
    return tagoSingle();
  });
  const first=get([ta,tb]);
  await started.promise;
  await get(tc);
  slow.resolve(new Response("",{status:503,headers:{"Retry-After":"10"}}));
  await first;
  clock(144999);
  const other=await get([td,H17]);
  assert.equal(other.routes.find(r=>r.id===H17).running,0);
  assert.deepEqual(calls,[["/tago/locations",[ta,tb].join(",")],["/tago/location",tc],["/gbis/location",H17.slice(3)]]);
  clock(145000);
  await get([ta,tb]);
  clock(225999);
  await get(td);
  assert.equal(hits,3);
  clock(226000);
  await get(td);
  clock(285999);
  await get(ta);
  assert.equal(hits,4);
  clock(286000);
  const restored=await Promise.all(Array.from({length:8},()=>get(ta)));
  assert.equal(hits,5);
  assert.ok(restored.every(feed=>feed.buses[0]?.route_id===ta));
});

test("#191 같은 승강장의 TAGO가 차단돼도 GBIS의 정상 관측과 갱신은 유지한다",async t=>{
  const {calls,clock,get}=await tagoFixture(t,"mixed",()=>new Response("",{status:429,headers:{"Retry-After":"900"}}));
  const first=await get([ta,H17]);
  assert.equal(first.stale,false);
  assert.equal(first.routes.find(route=>route.id===H17).running,0);
  assert.equal(first.routes.find(route=>route.id===ta).running,null);
  clock(361000);
  const later=await get([tb,H17]);
  assert.equal(later.age_seconds,0);
  assert.deepEqual(calls.map(([path])=>path),["/tago/location","/gbis/location","/gbis/location"]);
});

test("#191 TAGO 일괄 성공은 관측 시각부터, 누락·실패는 응답부터 중계 갱신 간격을 지킨다",async t=>{
  const {calls,clock,get}=await tagoFixture(t,"partial",ids=>ids.includes(",")
    ? Response.json({routes:[{routeId:tb,status:503},tagoRow(ta,31)]},{headers:{"X-TAGO-Refresh-Seconds":"181"}})
    : tagoSingle(181));
  const result=await get([ta,tb,tc]);
  assert.deepEqual(result.buses.map(b=>b.route_id),[ta]);
  assert.equal(result.age_seconds,31);
  assert.equal(result.routes.find(r=>r.id===tb).running,null);
  clock(149999);
  await get([ta,tb,tc]);
  await get(tb);
  assert.equal(calls.length,1);
  assert.equal((await get(td)).buses[0]?.route_id,td);
  clock(150000);
  await get([ta,tb,tc]);
  clock(180999);
  await get(tc);
  assert.deepEqual(calls.slice(1),[["/tago/location",td],["/tago/location",ta]]);
  clock(181000);
  await Promise.all([get(tb),get(tc)]);
  assert.deepEqual(calls.slice(3).map(([,id])=>id).sort(),[tb,tc]);
});

test("#191 오래된 성공·잘못된 관측 시각·통신 실패도 매 요청마다 중계기를 부르지 않는다",async t=>{
  const {calls,clock,get}=await tagoFixture(t,"stale",ids=>{
    if(ids.includes(","))return Response.json({routes:[{...tagoRow(ta,700),stale:true},{...tagoRow(tb),fetchedAt:"invalid"},tagoRow(tc)]});
    if(ids===td)throw new Error("offline");
    return tagoSingle();
  });
  const feed=await get([ta,tb,tc]);
  assert.deepEqual(feed.buses.map(b=>b.route_id),[tc]);
  await get(td);
  clock(29999);
  await get(td);
  clock(59999);
  await get([ta,tb,tc]);
  assert.equal(calls.length,2);
  clock(60000);
  assert.equal((await get(ta)).buses[0]?.route_id,ta);
  assert.equal(calls.length,3);
});

test("#85 GBIS 5번 재시도 대기 중에도 6번은 바로 갱신하며 공통 제한은 유지한다",async t=>{
  const {getBusFeed:feed}=await import("../src/lib/live/buses.ts?backoff");
  process.env.DATA_PROXY_BASE="https://fixture.invalid";
  delete process.env.OSAN_DISABLE_LIVE_BUSES;
  delete process.env.OSAN_LIVE_BUSES;
  globalThis.fixture={};
  const five="241318001", six="241283001";
  const get=id=>feed({host:"example.org",routeId:"GGB"+id});
  const start=Date.parse("2026-12-31T09:00:00+09:00");
  let now=start;
  t.mock.method(Date,"now",()=>now);
  const hits=[];
  const budget={"X-GBIS-Budget-Used":"45","X-GBIS-Budget-Limit":"850","X-GBIS-Upstream-Called":"0"};
  const fail=(reason,extra={},status=503)=>Response.json({reason},{
    status,headers:{"Retry-After":"508",...budget,...extra},
  });
  let failure=fail("error-backoff");
  t.mock.method(globalThis,"fetch",async url=>{
    const {hostname,pathname,searchParams}=new URL(url);
    assert.equal(hostname,"fixture.invalid");
    assert.equal(pathname,"/gbis/location");
    const id=searchParams.get("routeId");
    hits.push(id);
    if (id===five && failure) return failure;
    return Response.json({response:{msgHeader:{resultCode:0},msgBody:{busLocationList:id===six
      ? [{stationId:"223000522",stationSeq:16,vehId:"mock-six"}] : []}}},
      {headers:{"X-Fetched-At":new Date(now).toISOString()}});
  });
  await get(five);
  now=start+1000;
  const results=await Promise.all(Array.from({length:8},()=>get(six)));
  assert.deepEqual(hits,[five,six]);
  for(const result of results){
    assert.equal(result.stale,false);
    assert.equal(result.buses[0].station_name,"원영화남아파트");
  }
  now=start+507999;
  await get(five);
  assert.deepEqual(hits,[five,six]);
  failure=null;
  now=start+508000;
  await get(five);
  assert.deepEqual(hits,[five,six,five]);

  for (const common of [
    fail("error-backoff",{},429),fail("daily-budget"),fail("quota-backoff"),fail("paced"),
    fail("error-backoff",{"X-GBIS-Budget-Used":"850"}),
    fail("error-backoff",{"X-GBIS-Budget-Used":""}),
    fail("error-backoff",{"X-GBIS-Budget-Limit":"invalid"}),
    fail("error-backoff",{"X-GBIS-Upstream-Called":"1"}),
    fail("error-backoff",{"X-Stale-Reason":"upstream-code-22"}),
    fail("unknown"),new Response("offline",{status:503}),
  ]){
    failure=common;
    now+=601000;
    hits.length=0;
    await get(five);
    now+=1000;
    await get(six);
    assert.deepEqual(hits,[five]);
  }
});

test("#59 아침 출발에서 예측 노선이 바뀌면 방향도 함께 바뀌고 오래된 예측의 방향은 숨긴다",async t=>{
  const {DailyBrief}=await import("../src/components/DailyBrief.tsx");
  const now=Date.parse("2026-12-31T08:00:00+09:00");
  t.mock.method(Date,"now",()=>now);
  const view=(route_name,next_stop,ms=0)=>renderToStaticMarkup(createElement(DailyBrief,{
    stop:"은계주공아파트.리버빌아파트",routeNumbers:["H19","8","201","8302"],
    events:[],places:[],weather:{source:"snapshot"},arrivalAt:at(ms),
    arrivalStatus:"ok",arrival:{route_name,predict_min:"3",next_stop},
  }));
  assert.match(view("8302","오산시청옆"),/다음 · 오산시청옆.*8302번 · 3분 후/);
  assert.match(view("8","희망아파트앞"),/다음 · 희망아파트앞.*8번 · 3분 후/);
  assert.match(view("8302",null),/노선별 방향 확인/);
  assert.doesNotMatch(view("8302","오산시청옆",120000),/오산시청옆|3분 후/);
});

test("#71 도착 예측에 공급된 저상·예약 구분과 운행표 시각의 기준점을 표시한다",async()=>{
  const stop=(await loadRelayStops()).stops.find(s=>s.station_id==="223000267");
  const html=renderToStaticMarkup(createElement(BusPanel,{stop:{...stop,dist_m:12},data:{
    arrivalStatus:"ok",arrivalAt:at(0),scheduleDay:"평일",scheduleAt:"2026-12-31",
    arrivals:[{route_name:"7",vehicle_type:"저상버스",predict_min:"2"},
      {route_name:"53",vehicle_type:"예약버스",predict_min:"5"}],
    routes:[{route_no:"53",id:"fixture",is_village:true,origin:"기점",first:"08:00",last:"08:00"}],
  }}));
  assert.match(html,/저상버스.*2분 후.*예약버스.*5분 후/);
  assert.match(html,/마을버스/);
  assert.match(html,/기점 출발/);
  assert.equal(html.match(/08:00/g).length,1);
});

test("#76 내일 준비에는 내일 운행표만, 오늘에는 도착 예정과 오늘의 기점 출발 시각을 표시한다",async t=>{
  const {stationTimetable}=await import("../src/lib/live/bus-schedule.ts");
  const {DailyBrief}=await import("../src/components/DailyBrief.tsx");
  let now=Date.parse("2026-12-31T20:30:00+09:00");
  t.mock.method(Date,"now",()=>now);
  const stop=(await loadRelayStops()).stops.find(s=>s.station_id==="223000268");
  const brief=renderToStaticMarkup(createElement(DailyBrief,{
    stop:stop.name,routeNumbers:["7","53"],home:stop,events:[],places:[],weather:{source:"snapshot"},
    arrivalAt:at(0),arrivalStatus:"ok",arrival:{route_name:"7",predict_min:"0"},
  }));
  assert.match(brief,/내일 버스 시간표/);
  assert.doesNotMatch(brief,/곧 도착/);
  const schedule=await stationTimetable(stop.station_id,new Date(now),true);
  const view=(initialDate,status="ok")=>renderToStaticMarkup(createElement(BusPanel,{
    stop:{...stop,dist_m:22},initialDate,data:{
      arrivalStatus:status,arrivalAt:at(0),scheduleDate:schedule.schedule_date,
      timetableUrl:schedule.timetable_url,scheduleDay:schedule.schedule_day,scheduleAt:schedule.schedule_at,
      routes:schedule.routes,tomorrow:schedule.next_schedule,
      arrivals:status==="ok"?[{route_name:"7",predict_min:"0"}]:[],
    },
  }));
  assert.match(view(""),/곧 도착.*12월 31일.*평일.*22:15/);
  for(const status of ["ok","limited","stale","unavailable"]){
    const plan=view("2027-01-01",status);
    assert.match(plan,/1월 1일.*신정.*공휴일/);
    assert.doesNotMatch(plan,/곧 도착|도착 예정|22:15|경기버스에서 도착 시간 보기|한도/);
    assert.match(plan,/23[–분]/);
    assert.match(plan,/운행표에서 53번 확인/);
  }
  now=Date.parse("2027-01-01T00:00:01+09:00");
  assert.match(view("2027-01-01","limited"),/경기버스에서 도착 시간 보기.*신정.*공휴일/);
  assert.doesNotMatch(view("2027-01-02","limited"),/22:15|23:30|신정|곧 도착/);
  assert.match(view("2027-01-02","limited"),/경기버스에서 노선 번호와 이용할 요일/);
});
