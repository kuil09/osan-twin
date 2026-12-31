// node --experimental-strip-types --test scripts/check-bus-arrivals.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";

registerHooks({
  resolve(id, context, next) {
    if (id.endsWith(".json")) return { ...next(id, context), importAttributes: { type: "json" } };
    if (id.startsWith("@/")) return next(new URL("../src/" + id.slice(2) + ".ts", import.meta.url).href, context);
    return next(id, context);
  },
});
const { GbisCache, allowance, kstDay } = await import("../relay/src/gbis.ts");
const { stationTimetable } = await import("../src/lib/live/bus-schedule.ts");
const { getStationArrivals } = await import("../src/lib/live/arrivals.ts");
const { loadRelayStops } = await import("../src/lib/osan-stops.ts");

const weekday = new Date("2026-12-31T14:59:59Z");
const holiday = new Date("2026-12-31T15:00:00Z");
const sample = { response: { msgHeader: { resultCode: 0 }, msgBody: { busArrivalList: [{
  routeName: 7, predictTime1: 0, predictTime2: 16, locationNo1: 0, locationNo2: 8, routeDestName: "주공11단지후문",
}] } } };

test("대우푸르지오 양방향 정류장의 7번 기점 출발시각과 다음 정류소가 다르다", async () => {
  const a = await stationTimetable("223000267", weekday);
  const b = await stationTimetable("223000268", weekday);
  assert.equal(a.routes.length, 5);
  const first = a.routes.find(r => r.route_no === "7");
  const back = b.routes.find(r => r.route_no === "7");
  assert.deepEqual([first.next_stop, first.origin, first.first, first.last], ["원동푸르지오후문", "오산교통차고지", "05:00", "22:20"]);
  assert.deepEqual([back.next_stop, back.origin, back.first, back.last], ["오산마을.한국마트", "주공11단지후문", "06:05", "23:30"]);
  assert.equal(first.destination, back.origin);
  assert.equal(first.interval_min, 20);
  assert.equal(await stationTimetable("000000000"), null);
});

test("신정 자정에는 공휴일 원문이 있는 노선만 시각을 제시한다", async () => {
  const response = await stationTimetable("223000268", holiday);
  assert.equal(response.schedule_day, "공휴일");
  assert.equal(response.routes.find(r => r.route_no === "7").interval_min, 23);
  const village = response.routes.find(r => r.route_no === "53");
  assert.equal(village.first, null);
  assert.equal(village.interval_min, null);
  assert.ok(village.timetable_url.includes("townBus"));
});

test("전체 정류장 경유 노선이 유실되지 않고 불명확한 방향에 출발시각을 합성하지 않는다", async () => {
  for (const stop of (await loadRelayStops()).stops) {
    const result = await stationTimetable(stop.station_id, weekday);
    assert.deepEqual(result.routes.map(r => r.id), stop.routes.map(r => r.id));
    for (const r of result.routes) {
      assert.doesNotMatch(r.next_stop ?? "", /미정차/);
      if (r.first || r.last) assert.ok(r.origin && r.destination && r.next_stop);
      if (r.interval_min) assert.ok(r.interval_max >= r.interval_min);
    }
  }
});

test("536초 된 712초 캐시에서도 시간표 유지, 새 예측 수신 후 시간 보정", async t => {
  let now = +weekday - 3_600_000;
  t.mock.method(Date, "now", () => now);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify(sample), {
    headers: { "X-GBIS-Refresh-Seconds": "712", "X-Age": ++calls === 1 ? "536" : "0" },
  }));
  process.env.DATA_PROXY_BASE = "https://fixture.invalid";
  process.env.OSAN_LIVE_BUSES = "1";
  delete process.env.OSAN_DISABLE_LIVE_BUSES;
  const get = () => getStationArrivals("223000268", "localhost");
  const old = await get();
  assert.equal(old.status, "stale");
  assert.equal(old.arrivals.length, 0);
  assert.equal(old.routes.length, 5);
  now += 30_000;
  assert.equal((await get()).arrivals[0].predict_min, "0");
  now += 60_000;
  const next = (await get()).arrivals[0];
  assert.deepEqual([next.predict_min, next.remain_stops], ["15", "8"]);
  assert.equal(calls, 2);
});

test("7개 정류장 조회 후 여유 예산 내 재갱신과 일일·시간당 허용량 준수", async t => {
  const now = +weekday;
  t.mock.method(Date, "now", () => now);
  const id = "223000268";
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; return Response.json(sample); });
  const entries = new Map();
  const storage = { get: async k => entries.get(k), put: async (k, v) => entries.set(k, v) };
  const relay = new GbisCache({ storage }, { DATA_GO_KR_KEY: "dummy-fixture" });
  const get = async used => {
    const keys = {};
    for (let i = 0; i < 6; i++) keys[i] = {lastRequestedAt: now, nextAttemptAt: 0};
    entries.set("svc:arrival", { budget: { day: kstDay(now), calls: used, blockedUntil: 0 }, keys });
    entries.set("e:arrival:" + id, {body: JSON.stringify(sample), fetchedAt: now - 536000, empty: false});
    return relay.fetch(new Request("https://fixture.invalid/?service=arrival&id=" + id));
  };
  const fresh = await get(41);
  assert.equal(fresh.headers.get("X-GBIS-Refresh-Seconds"), "90");
  assert.equal(fresh.headers.get("X-GBIS-Upstream-Called"), "1");
  for (const used of [allowance(now), 850]) assert.equal((await get(used)).headers.get("X-GBIS-Upstream-Called"), "0");
  assert.equal(calls, 1);
});

test("미정차 경유점은 정류장 추천과 도착 조회에서 제외하고 다음 승강장까지 건너뛴다", async t => {
  const { stops } = await loadRelayStops();
  assert.ok(stops.every(stop => !stop.name.includes("미정차")));
  assert.ok(stops.some(stop => stop.station_id === "223000537"));
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => { calls++; throw new Error("unexpected fetch"); });
  for (const id of ["277104530", "277104531", "277103446", "277103447"]) {
    assert.equal(await stationTimetable(id), null);
    assert.equal((await getStationArrivals(id, "osan-twin.vercel.app")).status, "unavailable");
  }
  assert.equal(calls, 0);
  const { routes } = await stationTimetable("223000537", weekday);
  assert.equal(routes.find(r => r.route_no === "33").next_stop, "오산역.오산터미널");
  assert.equal(routes.find(r => r.route_no === "53").next_stop, "(구)화성동부경찰서.르마레시티");
});

test("도착정보 일일 상한에서 자정까지 중계 재시도 없이 해당 승강장 운행표를 유지한다", async t => {
  process.env.DATA_PROXY_BASE = "https://limit.invalid";
  process.env.OSAN_LIVE_BUSES = "1";
  delete process.env.OSAN_DISABLE_LIVE_BUSES;
  let now = +weekday - 3_600_000;
  t.mock.method(Date, "now", () => now);
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    return Response.json(sample, {headers:{
      "X-GBIS-Budget-Limit":"850", "X-GBIS-Budget-Used":"850",
      "X-Stale":"1", "X-Stale-Reason":"daily-budget",
    }});
  });
  const get = () => getStationArrivals("223000029", "localhost");
  const data = await get();
  assert.equal(data.refresh_at,holiday.toISOString());
  assert.equal(data.status,"limited");
  assert.equal(data.routes.length,17);
  assert.deepEqual(data.arrivals,[]);
  now += 1_800_000;
  await get();
  assert.equal(calls,1);
  now = +holiday;
  await get();
  assert.equal(calls,2);
});

test("시각과 경과 시간이 빠진 응답은 새 예측으로 간주하지 않는다", async t => {
  process.env.DATA_PROXY_BASE = "https://undated.invalid";
  process.env.OSAN_LIVE_BUSES = "1";
  delete process.env.OSAN_DISABLE_LIVE_BUSES;
  t.mock.method(globalThis, "fetch", async () => Response.json(sample));
  const data = await getStationArrivals("223000266","localhost");
  assert.equal(data.status,"stale");
  assert.equal(data.routes.length,3);
  assert.deepEqual(data.arrivals,[]);
});

test("#59 같은 승강장에 도착하는 8302·8번은 경기도 노선 ID에 따라 다른 다음 정류장을 표시한다", async t => {
  process.env.DATA_PROXY_BASE = "https://platform.invalid";
  process.env.OSAN_LIVE_BUSES = "1";
  delete process.env.OSAN_DISABLE_LIVE_BUSES;
  const rows = [
    {stationId:223000013,routeName:"8302",routeId:234001745,predictTime1:"3"},
    {routeName:8,routeId:"223000099",predictTime1:4},
    {routeName:"C2",predictTime1:6},
    {routeName:"8302",routeId:"223000099",predictTime1:7},
    {stationId:223000268,routeName:"7",routeId:"223000008",predictTime1:1},
  ];
  let calls = 0;
  t.mock.method(globalThis,"fetch",async()=>{
    calls++;
    return Response.json({response:{msgHeader:{resultCode:0},msgBody:{busArrivalList:rows}}},
      {headers:{"X-Age":"0"}});
  });
  const data = await getStationArrivals("223000013","localhost");
  assert.ok(data.routes.every(r => !r.journey), "live polls must not transfer full route shapes");
  assert.deepEqual(data.arrivals.map(a=>a.route_id),["GGB234001745","GGB223000099",undefined,undefined]);
  assert.deepEqual(data.arrivals.map(a=>[a.route_name,a.next_stop]),[
    ["8302","오산시청옆"],["8","희망아파트앞"],["C2",null],["8302",null],
  ]);
  assert.equal(calls,1);
});

test("#59 공통 다음 정류장 표시는 모든 노선이 같은 경우만 허용한다",async()=>{
  const {platformDirection} = await import("../src/lib/live/bus-schedule.ts");
  const lookup = async id => platformDirection((await stationTimetable(id,weekday)).routes);
  assert.deepEqual(await lookup("223000014"), {direction:"농협"});
  assert.equal((await lookup("223000013")).direction,undefined);
  assert.deepEqual((await lookup("223000267")).directionExamples[0],{route_no:"53",next_stop:"원동푸르지오후문"});
  assert.deepEqual((await lookup("223000268")).directionExamples[0],{route_no:"53",next_stop:"오산마을.한국마트"});
  assert.equal(await stationTimetable("223000111",weekday),null);
  for (const stop of (await loadRelayStops()).stops) {
    const {routes}=await stationTimetable(stop.station_id,weekday);
    const {direction,directionExamples}=platformDirection(routes);
    if (direction) assert.ok(routes.every(row=>row.next_stop===direction));
    for (const item of directionExamples??[]) assert.ok(routes.some(row=>
      row.route_no===item.route_no && row.next_stop===item.next_stop));
  }
});

test("#70 마지막 한 번만 등장하는 노선만 제외하고 같은 정류장의 승차 노선은 보존한다",async t=>{
  const read=file=>JSON.parse(readFileSync(new URL("../data/"+file,import.meta.url)));
  const original=read("osan_relay_stops.json").stops;
  const shapes=new Map(read("bus_routes.json").routes.map(({id,stop_count})=>{
    const {stops}=read("bus_shapes/"+id+".json");
    assert.equal(stops.length,stop_count);
    return [id,stops.map(s=>s.gbis_station_id)];
  }));
  const {stops}=await loadRelayStops();
  const retained=new Map(stops.map(s=>[s.station_id,s.routes]));
  const {isFinalOnly}=await import("../src/lib/osan-stops.ts");
  for (const {station_id:id,name,routes} of original) {
    if(name.includes("미정차"))continue;
    const expected=routes.filter(route=>{
      const path=shapes.get(route.id);
      const final=path.indexOf(id)===path.length-1;
      assert.equal(isFinalOnly(id,route.id),final,id+" "+route.id);
      return !final;
    });
    assert.deepEqual(retained.get(id)??[],expected,id);
  }
  assert.equal(stops.length,430);
  t.mock.method(globalThis,"fetch",()=>assert.fail("종점 전용 조회 금지"));
  for(const id of ["223000111","223000211","223000295","223000390","223000406","223000518","223000543"]) {
    assert.equal(await stationTimetable(id),null);
    assert.equal((await getStationArrivals(id,"localhost")).status,"unavailable");
  }
  assert.equal((await stationTimetable("223000107",weekday)).routes[0].next_stop,"현대빌딩");
  assert.ok(retained.get("223000294").some(r=>r.route_no==="1550-1"));
  assert.ok(retained.get("223000407").some(r=>r.route_no==="7"));
});

test("#70 오산역 공항행 승강장과 반대편의 종착·경유 노선을 구분한다",async()=>{
  const outbound=(await stationTimetable("223000473",weekday)).routes;
  const reverse=(await stationTimetable("223000475",weekday)).routes;
  const gimpo=outbound.find(r=>r.route_no==="8848");
  assert.deepEqual([gimpo.first,gimpo.last,gimpo.next_stop],["05:10","17:00","오산대역후문"]);
  assert.match(gimpo.timetable_url,/airpGimpo/);
  assert.ok(!reverse.some(r=>r.route_no==="8848"));
  assert.ok(reverse.some(r=>r.route_no==="8834-1"));
  const incheon=outbound.find(r=>r.route_no==="8834");
  assert.equal(incheon.first,null);
  assert.match(incheon.timetable_url,/airpIncheon/);
});

test("#71 운행중 예측만 사용하고 시간 보정 뒤에도 같은 차량의 특수차량 구분을 유지한다",async t=>{
  process.env.DATA_PROXY_BASE="https://vehicle-type.invalid";
  process.env.OSAN_LIVE_BUSES="1";
  delete process.env.OSAN_DISABLE_LIVE_BUSES;
  let now=+weekday-3600000, calls=0;
  t.mock.method(Date,"now",()=>now);
  const rows=[
    {routeName:"STOP",flag:"STOP",predictTime1:0},
    {routeName:"WAIT",flag:"WAIT",predictTime1:0},
    {routeName:"8848",routeId:241007261,flag:"RUN",predictTime1:0},
    {routeName:"8834-1",flag:"RUN",lowPlate1:1,lowPlate2:6,predictTime1:0,predictTime2:8},
    {routeName:"8834",flag:"PASS",predictTime1:3,lowPlate1:0},
  ];
  t.mock.method(globalThis,"fetch",async()=>{
    calls++;
    return Response.json({response:{msgHeader:{resultCode:0},msgBody:{busArrivalList:rows}}},
      {headers:{"X-Age":"0","X-GBIS-Refresh-Seconds":"510"}});
  });
  const get=async()=> (await getStationArrivals("223000475","localhost")).arrivals
    .map(a=>[a.route_name,a.predict_min,a.vehicle_type]);
  assert.deepEqual(await get(),[["8834-1","0","저상버스"],["8834","3",undefined]]);
  now+=60000;
  assert.deepEqual(await get(),[["8834","2",undefined],["8834-1","7","예약버스"]]);
  assert.equal(calls,1);
});

test("#76 날짜별 차이만 적용해도 신정 전후·주말의 실제 저장 운행표와 일치한다",async()=>{
  const {stops}=await loadRelayStops();
  for(const ymd of ["2026-12-30","2026-12-31","2027-01-01","2027-01-02","2027-01-03"]){
    const at=new Date(ymd+"T20:30:00+09:00");
    // Check all platforms across the public holiday boundary and a sample for other day types.
    for(const {station_id:id} of ymd==="2026-12-31" ? stops : stops.slice(0,12)){
      const {routes,next_schedule:next}=await stationTimetable(id,at,true);
      const tomorrow=await stationTimetable(id,new Date(+at+86400000),false,true);
      assert.equal(next.date,tomorrow.schedule_date);
      assert.equal(next.day,tomorrow.schedule_day);
      assert.equal(next.collected,tomorrow.schedule_at);
      assert.deepEqual(routes.map(r=>({...r,...next.changes.find(c=>c.id===r.id)})),tomorrow.routes,id);
      if(ymd==="2026-12-30")assert.deepEqual(next.changes,[]);
    }
  }
});

test("#12 한도 임박 시 유효한 예측을 보존하고 소진 시에도 내일 운행표에 추가 요청이 없다",async t=>{
  process.env.DATA_PROXY_BASE="https://budget-schedule.invalid";
  process.env.OSAN_LIVE_BUSES="1";
  delete process.env.OSAN_DISABLE_LIVE_BUSES;
  const clock=Date.parse("2026-12-31T20:30:00+09:00");
  t.mock.method(Date,"now",()=>clock);
  let calls=0;
  t.mock.method(globalThis,"fetch",async()=>{
    calls++;
    return Response.json(sample,{headers:{
      "X-GBIS-Budget-Limit":"850","X-GBIS-Budget-Used":calls===1?"849":"850",
      "X-Age":"0","X-Stale":calls===1?"0":"1","X-GBIS-Refresh-Seconds":"510",
    }});
  });
  for(const id of ["223000268","223000267"]){
    const live=id==="223000268";
    const response=await getStationArrivals(id,"localhost");
    assert.equal(response.status,live?"ok":"limited");
    assert.equal(response.arrivals.length,live?1:0);
    assert.equal(response.schedule_day,"평일");
    assert.equal(response.next_schedule.day,"공휴일");
    assert.equal(response.next_schedule.date,"2027-01-01");
    await getStationArrivals(id,"localhost");
  }
  assert.equal(calls,2);
});

test("#115 저장 운행표 전용 요청은 오늘·내일을 내려주고 GBIS 중계를 호출하지 않는다",async t=>{
  const before={...process.env};
  t.after(()=>{process.env=before});
  process.env.OSAN_LIVE_BUSES="1";
  process.env.DATA_PROXY_BASE="https://timetable-only.invalid";
  let calls=0;
  t.mock.method(globalThis,"fetch",async ()=>{calls++;throw Error("unexpected")});
  const result=await getStationArrivals("223000268","osan-twin.vercel.app",true);
  assert.equal(result.station_id,"223000268");
  assert.ok(result.routes.some(r=>r.route_no==="7"));
  assert.ok(result.next_schedule.date>result.schedule_date);
  assert.equal(result.live,false);
  assert.deepEqual(result.arrivals,[]);
  assert.equal(calls,0);
});
