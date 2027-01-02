// No deployment, database or external services. All addresses are fixtures.
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {test} from "node:test";

const src=new URL("../src/",import.meta.url);
const stub=body=>({shortCircuit:true,url:"data:text/javascript,"+encodeURIComponent(body)});
registerHooks({resolve(id,context,next){
  if (!context.parentURL?.startsWith(src.href)) return next(id,context);
  if (id==="next/server") return stub("export const NextResponse=Response;export const after=()=>globalThis.touches.jobs++");
  if (id==="@/lib/live/places") return stub("export const getOpenPlaces=host=>globalThis.touches.directory(host)");
  if (id==="@/lib/live/arrivals") return stub("export const emptyArrivals=()=>({});export async function getStationArrivals(){globalThis.touches.arrivals++;return {arrivals:[]}}");
  if (id==="@/lib/live/buses") return stub("export async function getBusFeed(){globalThis.touches.buses++;return {buses:[]}}");
  if (id==="@/lib/live/local-refresh") return stub("export const kickLocalRefresh=()=>{};export const prepareLocalNotices=()=>globalThis.touches.db++");
  if (id==="@/lib/nearby") return stub("export async function nearbyAround(){globalThis.touches.nearby++;return {places:[]}}");
  if (id==="@/lib/home-candidate") return stub("export const homeDistrict=()=> '중앙동'");
  if (id==="@/lib/home-range") return stub("export const HOME_RADIUS_M=600,SHOP_RADIUS_M=600");
  if (id.startsWith("@/")) return next(new URL(id.slice(2)+".ts",src).href,context);
  if (id.startsWith(".")) return next(new URL(id+".ts",context.parentURL).href,context);
  return next(id,context);
}});
const instant=Date.parse("2027-01-02T00:00:00Z");
const incoming=(path,ip="192.0.2.7",init={})=>new Request("https://app.invalid/api/"+path,{
  ...init,headers:{"x-vercel-forwarded-for":ip,...init.headers}
});
function fixture(t){
  const old=process.env;
  process.env={...old,VERCEL:"1",VERCEL_ENV:"production"};
  const touches=globalThis.touches={buses:0,arrivals:0,nearby:0,db:0,jobs:0};
  t.after(()=>{process.env=old;delete globalThis.touches;});
  t.mock.method(globalThis,"fetch",()=>assert.fail("unexpected network"));
  return touches;
}
test("공용 네트워크 동시 100명은 통과하고 초과한 주변 요청은 DB·후속 작업 없이 쉬었다 복구",async t=>{
  const calls=fixture(t);
  let now=instant;
  t.mock.method(Date,"now",()=>now);
  const {GET,POST}=await import("../src/app/api/nearby/route.ts");
  const form=()=>incoming("nearby",undefined,{method:"POST",headers:{"content-type":"application/x-www-form-urlencoded"},body:"lat=37.1498&lon=127.0772"});
  const all=await Promise.all(Array.from({length:100},()=>POST(form())));
  assert.ok(all.every(r=>r.status===200 && r.headers.get("cache-control")==="no-store"));
  const read=async ip=>GET(incoming("nearby?lat=37.1498&lon=127.0772",ip));
  for(let i=0;i<20;i++) assert.equal((await read()).status,200);
  const deny=await POST(form());
  assert.equal(deny.status,429);
  assert.equal(deny.headers.get("retry-after"),"5");
  assert.match(deny.headers.get("cache-control"),/no-store/);
  assert.equal(await deny.text(),"");
  assert.deepEqual(calls,{buses:0,arrivals:0,nearby:120,db:120,jobs:120});
  assert.equal((await read("2001:db8::1")).status,200);
  now+=4999;
  assert.equal((await read()).status,429);
  now++;
  assert.equal((await read()).status,200);
  now+=600_000;
  assert.equal((await read()).status,200);
  assert.equal(calls.db,123);
});
test("응답 없는 반복 쓰기와 서버 간접 호출은 다른 기능의 예산을 빼앗지 않는다",async t=>{
  fixture(t);
  let now=instant;
  t.mock.method(Date,"now",()=>now);
  const {overBudget}=await import("../src/lib/request-budget.ts?test=isolated");
  const req=incoming("usage");
  for(let n=0;n<120;n++) assert.equal(overBudget(req,"usage"),undefined);
  assert.equal(overBudget(req,"usage").status,429);
  assert.equal(overBudget(req,"arrivals"),undefined);
  assert.equal(overBudget(req,"cameras"),undefined);
  assert.equal(overBudget(req,"buses"),undefined);
  assert.equal(overBudget(req,"nearby"),undefined);
  // Changing an untrusted forwarding header never creates a new budget.
  assert.equal(overBudget(incoming("usage",undefined,{headers:{"x-forwarded-for":"192.0.2.99"}}),"usage").status,429);
  for(let n=0;n<480;n++) assert.equal(overBudget(incoming("usage","2001:db8::"+(n+1).toString(16)),"usage"),undefined);
  assert.equal(overBudget(incoming("usage","192.0.2.34"),"usage").status,429);
  now+=60_000;
  assert.equal(overBudget(incoming("usage","192.0.2.34"),"usage"),undefined);
  delete process.env.VERCEL;
  for(let n=0;n<125;n++) assert.equal(overBudget(req,"usage"),undefined);
});
test("송신 길이가 없거나 틀린 작은 POST 본문도 바이트 한도에서 멈춘다",async t=>{
  fixture(t);
  const {smallBody}=await import("../src/lib/request-budget.ts");
  const post=(body,headers)=>incoming("usage",undefined,{method:"POST",body,headers,duplex:"half"});
  assert.equal(await smallBody(post("bus"),3),"bus");
  assert.equal(await smallBody(post("한글"),4),null);
  assert.equal(await smallBody(post("bus",{"content-length":"2"}),12),null);
  assert.equal(await smallBody(post("bus",{"content-encoding":"gzip"}),12),null);
  assert.equal(await smallBody(post(new Uint8Array([255])),12),null);
  let cancelled=false;
  const chunks=new ReadableStream({pull(c){c.enqueue(new Uint8Array(95))},cancel(){cancelled=true}});
  assert.equal(await smallBody(post(chunks),128),null);
  assert.equal(cancelled,true);
});
test("노선과 승강장의 모호한 조회는 갱신 작업 전에 거부하고 정상 링크는 받는다",async t=>{
  const calls=fixture(t);
  const buses=(await import("../src/app/api/buses/route.ts")).GET;
  const arrivals=(await import("../src/app/api/arrivals/route.ts")).GET;
  for(const q of ["?routes=","?village=0","?t=1","?routeId=12","?routes=GGB241244042,GGB241244042",
    "?routes=GGB241244042&village=1","?snapshot=1&snapshot=1","?routeId=241244042&other=no"]) {
    assert.equal((await buses(incoming("buses"+q))).status,400);
  }
  for(const q of ["","?stationId=bad","?stationId=223000268&stationId=223000267","?stationId=223000268&day=2027-01-02",
    "?stationId=223000268&only=unexpected","?stationId=223000268&only=timetable&day=x"]){
    assert.equal((await arrivals(incoming("arrivals"+q))).status,400);
  }
  assert.equal(calls.buses+calls.arrivals,0);
  for (const q of ["","?snapshot=1","?routeId=241244042","?village=1","?routes=GGB241244042%2CGGB241317012"]) {
    assert.equal((await buses(incoming("buses"+q))).status,200);
  }
  for (const q of ["","&only=timetable","&only=timetable&day=2027-01-02"]) {
    assert.equal((await arrivals(incoming("arrivals?stationId=223000268"+q))).status,200);
  }
  assert.equal(calls.buses,5);
  assert.equal(calls.arrivals,3);
});
test("미리보기 배포에 운영 설정이 잘못 상속돼도 직접 키·중계·DB 예약을 쓰지 않는다", async t=>{
  fixture(t);
  const settings=process.env;
  Object.assign(settings,{VERCEL_ENV:"preview",DATA_GO_KR_KEY:"fixture",ITS_API_KEY:"fixture",
    DATA_PROXY_BASE:"https://relay.invalid",DATABASE_URL:"offline"});
  const keys=await import("../src/lib/live/keys.ts");
  const {busProxyBase}=await import("../src/lib/live/proxy.ts");
  const {providerJson,providerKey}=await import("../src/lib/live/provider-request.ts");
  const {directoryRead}=await import("../src/lib/live/public-directory.ts");
  assert.equal(keys.gbisKey(),"");
  assert.equal(keys.itsKey(),"");
  assert.equal(providerKey("fixture"),undefined);
  assert.equal(busProxyBase("osan-twin.vercel.app"),"");
  assert.equal(await directoryRead("jobs","2027-01-02",()=>assert.fail("external data")),null);
  await assert.rejects(providerJson("neis","SchoolSchedule","https://test.invalid",{}),e=>e.status===503);
  assert.equal(globalThis.fetch.mock.callCount(),0);
  delete settings.VERCEL;
  settings.VERCEL_ENV="development";
  assert.equal(keys.gbisKey(),"fixture");
});

test("공개 명부는 같은 분의 동시 요청과 변형 호스트를 합치고 오류 및 시각 변경 후에 새로 만든다", async t => {
  const calls = fixture(t);
  let now = instant + 50_000, reads = 0, failed = false;
  t.mock.method(Date,"now",()=>now);
  calls.directory = async host => {
    reads++;
    if (failed) throw new Error("not ready");
    return {host,reads};
  };
  const {GET} = await import("../src/app/api/places/route.ts");
  const get = (host="osan-twin.vercel.app") => GET(incoming("places",undefined,{headers:{host}}));
  const group = await Promise.all(Array.from({length:100},()=>get()));
  assert.equal(reads,1);
  for (const response of group) {
    assert.equal(response.status,200);
    assert.match(response.headers.get("Cache-Control"), /s-maxage=10,/);
    assert.deepEqual(await response.json(),{host:"osan-twin.vercel.app",reads:1});
  }
  for(let n=0;n<12;n++) assert.deepEqual(await (await get(n+".invalid")).json(),{host:"",reads:2});
  assert.equal(reads,2);
  now += 9_999;
  assert.equal((await get()).headers.get("Cache-Control"),"no-store");
  now++;
  failed = true;
  await assert.rejects(get(),/not ready/);
  failed = false;
  assert.equal((await (await get()).json()).reads,4);
  assert.match((await get()).headers.get("Cache-Control"),/s-maxage=30,/);
  now += 59_998;
  const next = get("another.invalid");
  now += 2;
  assert.deepEqual(await (await next).json(),{host:"",reads:6});
});
