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
const {publicTools}=await import("../src/lib/public-tools.ts");
const {GET}=await import("../src/app/api/station-times/route.ts");
const invoke=tools=>Object.fromEntries(tools.map(t=>[t.name,t.execute]));
const now=Date.parse("2027-01-01T00:05:00+09:00");

test("llms index starts with H1 and abstract, using first-party public links",()=>{
  const doc=readFileSync(new URL("../public/llms.txt",import.meta.url),"utf8");
  assert.match(doc,/^# 오산 트윈\n\n> /);
  assert.ok(doc.includes("## 교통"));
  const links=Array.from(doc.matchAll(/^- \[.*?\]\(([^)]*)\)/gm),m=>new URL(m[1]));
  assert.ok(links.length>=10);
  for(const u of links) {
    assert.equal(u.origin,"https://osan-twin.vercel.app");
    assert.doesNotMatch(u.href,/pins|nearby|neighbors|location|[?&](lat|lon)=|apiKey|\/players/);
  }
  const help=readFileSync(new URL("../public/webmcp.md",import.meta.url),"utf8");
  for (const tool of publicTools()) assert.ok(help.includes(tool.name));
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

test("a cached road reading over ten minutes old never produces a free-flow assessment",async t=>{
  t.mock.timers.enable({apis:["Date"],now});
  const data={fetchedAt:new Date(now-599_999).toISOString(),stale:false,unavailable:false,roads:[{road:"경기대로",speed:41}]};
  const {osan_traffic:traffic}=invoke(publicTools(async()=>data));
  assert.equal((await traffic({})).items[0].condition,"원활");
  t.mock.timers.tick(1);
  assert.deepEqual((await traffic({})).items,[]);
  assert.equal((await traffic({})).status,"unavailable");
});
