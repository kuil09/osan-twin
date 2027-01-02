// node --experimental-strip-types --test scripts/check-water.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { GAUGE_CODE, observation, validReading, waterAge } from "../src/lib/live/water-reading.ts";

const mock = source => ({url:"data:text/javascript,"+encodeURIComponent(source),shortCircuit:true});
registerHooks({
  resolve(id, ctx, next) {
    if (id === "next/server") return mock("export const NextResponse=Response;");
    if (id === "@/lib/live/proxy") {
      // Exercise the real allowlist using only the test configuration.
      const source=readFileSync(new URL("../src/lib/live/proxy.ts",import.meta.url),"utf8");
      return mock(ts.transpileModule(source.replaceAll("process.env.","globalThis.waterConfig."),{
        compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext},
      }).outputText);
    }
    if (id === "@/lib/live/kma") return mock("export function getKmaWeather(){throw Error()}");
    if (id === "@/lib/live/keys") return mock("export const airKoreaKey=()=>'',gbisKey=airKoreaKey,hrfcoKey=()=>globalThis.waterConfig.direct??'',itsKey=airKoreaKey,kmaKey=airKoreaKey;");
    if (id === "./water-reading") return next(id+".ts",ctx);
    if (id.startsWith("@/")) return next(new URL("../src/"+id.slice(2)+".ts",import.meta.url).href,ctx);
    return next(id,ctx);
  },
  load(url, ctx, next) {
    if(!url.endsWith(".tsx")) return next(url,ctx);
    const source = ts.transpileModule(readFileSync(new URL(url),"utf8"),{
      compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX},
    }).outputText;
    return {format:"module",source,shortCircuit:true};
  },
});
const {GET} = await import("../src/app/api/feeds/route.ts");
const {directWater} = await import("../src/lib/live/water.ts");
const {WaterReading, watchWater} = await import("../src/components/WaterLevelPanel.tsx");
const sample={currentLevel:1.23,gauge:{code:GAUGE_CODE},observedAt:"2026-12-31T23:50:00+09:00",stale:false};
const start=Date.parse(sample.observedAt);
const min=60000;
test("관측 시각 KST 변환·잘못된 날짜와 미래 관측 거부·20분 표시 전환·60분 만료",()=>{
  assert.equal(observation("202612312350"),sample.observedAt);
  for(const ts of ["202602300900","202612310065","2026-12-31T23:50:00","",undefined]) assert.equal(observation(ts),null);
  assert.equal(waterAge(sample.observedAt,start-1),"expired");
  assert.equal(validReading(sample,start+20*min-1).stale,false);
  assert.equal(validReading(sample,start+20*min).stale,true);
  assert.equal(validReading(sample,start+60*min),null);
  assert.equal(validReading({...sample,gauge:{code:"other"}},start),null);
});

test("직접 연결은 다른 오산 관측소를 배제하고 탑동대교 최신 유효값만 사용",t=>{
  t.mock.method(Date,"now",()=>start+min);
  const row={wlobscd:GAUGE_CODE,wl:"0",ymdhm:"202612312350"};
  const data=directWater([{...row,wlobscd:"other",wl:"8"},row,{...row,ymdhm:"202612312340",wl:"1.2"}],[]);
  assert.equal(data.currentLevel,0);
  assert.equal(data.observedAt,sample.observedAt);
  assert.equal(data.gauge.latitude,null);
  assert.throws(()=>directWater([{...row,wl:"-"}],[]));
});

test("미연결은 호출 0회, 동시 요청은 1회, 중계 타임아웃 시 오래된 값만 표시",async t=>{
  let now=start+min, calls=0, warn;
  t.mock.method(Date,"now",()=>now);
  t.mock.method(console,"warn",(...v)=>warn=v);
  t.mock.method(globalThis,"fetch",async url=>{
    calls++;
    assert.equal(url,"https://relay.invalid/hrfco/waterlevel");
    if(calls>1)throw new DOMException("test-secret","TimeoutError");
    return Response.json({...sample,status:"정상"});
  });
  const get=async()=> (await (await GET(new Request("https://example.invalid/api/feeds?only=water"))).json()).feeds[0];
  globalThis.waterConfig={DATA_PROXY_BASE:""};
  t.after(()=>{delete globalThis.waterConfig});
  assert.equal((await get()).status,"needs_key");
  assert.equal(calls,0);
  globalThis.waterConfig.DATA_PROXY_BASE="https://relay.invalid";
  const [a,b]=await Promise.all([get(),get()]);
  assert.equal(a.data.stale,false);
  assert.deepEqual(a,b);
  assert.equal(calls,1);
  now=start+12*min;
  const fallback=await get();
  assert.equal(fallback.data.stale,true);
  assert.equal(fallback.data.observedAt,sample.observedAt);
  assert.equal(calls,2);
  assert.equal(warn[1].timeout,true);
  assert.doesNotMatch(JSON.stringify([warn,fallback]),/test-secret|정상/);
  now=start+60*min;
  assert.equal((await get()).data,undefined);
});

test("지도와 오늘 패널은 같은 요청을 공유하며 탭 복귀 때 이전 값을 숨긴다", async t=>{
  let now=start+min,calls=0;
  t.mock.method(Date,"now",()=>now);
  t.mock.method(globalThis,"fetch",async()=>{calls++;return Response.json({feeds:[{id:"hrfco_water",status:"active",data:sample}]})});
  globalThis.document=Object.assign(new EventTarget(),{visibilityState:"visible"});
  globalThis.window={setTimeout:()=>1,clearTimeout:()=>{}};
  let map,home;
  const stopMap=watchWater(view=>map=view);
  const stopHome=watchWater(view=>home=view);
  t.after(()=>{stopMap();stopHome();delete globalThis.document;delete globalThis.window});
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls,1);
  assert.equal(home.reading.stale,false);
  document.visibilityState="hidden";
  now=start+20*min;
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(home.reading.stale,true);
  now=start+61*min;
  document.visibilityState="visible";
  document.dispatchEvent(new Event("visibilitychange"));
  assert.equal(map.reading,null);
  assert.equal(home.reading,null);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(map.reading,null);
  assert.equal(calls,2);
});

test("관측과 홍수특보 분리·오래된 값과 관측 시각·미연결 시 공식 경로",()=>{
  const render=view=>renderToStaticMarkup(createElement(WaterReading,{view}));
  const html=render({reading:{...sample,stale:true}});
  assert.match(html,/오래된 관측 · 당시 1.23 m/);
  assert.match(html,/2026-12-31 23:50 관측/);
  const offline=render({offline:true,reading:null});
  assert.doesNotMatch(offline,/1.23|정상/);
  assert.match(offline,/연결되지/);
  assert.match(offline,/waterlevelList.do/);
  assert.match(offline,/fldfctCurrentList.do/);
});


test("공유 수위 중계는 운영 호스트에서만 허용하며 직접 키와 명시적 비활성화를 우선한다",async t=>{
  let now=start+121*min;
  t.mock.method(Date,"now",()=>now);
  const config=globalThis.waterConfig={VERCEL:"1",VERCEL_ENV:"production",OSAN_RELAY_TOKEN:"b".repeat(64)};
  t.after(()=>{delete globalThis.waterConfig});
  const calls=[];
  t.mock.method(globalThis,"fetch",async url=>{
    calls.push(url);
    if(url.includes("api.hrfco.go.kr"))return Response.json({content:[
      {wlobscd:GAUGE_CODE,wl:"0.20",ymdhm:"202701010200"},
    ]});
    return Response.json({...sample,observedAt:new Date(now-min).toISOString()});
  });
  const read=async headers=>{
    const res=await GET(new Request("https://example.invalid/api/feeds?only=water",{headers}));
    assert.equal(res.headers.get("cache-control"),"no-store");
    return (await res.json()).feeds[0];
  };
  const production={host:"osan-twin.vercel.app"};
  for(const host of ["localhost","osan-twin.vercel.app.example","another.vercel.app","osan-twin.vercel.app:8800"]){
    assert.equal((await read({host})).status,"needs_key");
  }
  for(const VERCEL_ENV of ["development","preview",undefined]){
    config.VERCEL_ENV=VERCEL_ENV;
    assert.equal((await read(production)).status,"needs_key");
  }
  config.VERCEL_ENV="production";
  config.DATA_PROXY_BASE=" ";
  assert.equal((await read(production)).status,"needs_key");
  assert.equal(calls.length,0);
  delete config.DATA_PROXY_BASE;
  const results=await Promise.all([read(production),read({host:"internal","x-forwarded-host":"OSAN-TWIN.vercel.app:443"})]);
  assert.deepEqual(calls,["https://osan-twin-data.under-09.workers.dev/hrfco/waterlevel"]);
  for(const row of results){
    assert.equal(row.status,"active");
    assert.equal(row.data.currentLevel,1.23);
  }
  assert.equal((await read({host:"unknown.invalid"})).status,"needs_key");
  now+=11*min;
  config.direct="fake-water-test";
  const direct=await read(production);
  assert.equal(direct.data.currentLevel,0.2);
  assert.equal(calls.length,3);
  assert.equal(calls.slice(1).every(url=>url.startsWith("https://api.hrfco.go.kr/")),true);
  assert.doesNotMatch(JSON.stringify(direct),/fake-water-test/);
});

test("일시적인 수위 오류는 1분 뒤 공유 갱신하고 정상 관측은 10분간 재사용",async t=>{
  let now=start+6*3600000, calls=0;
  t.mock.method(Date,"now",()=>now);
  t.mock.method(globalThis,"fetch",async()=>{
    calls++;
    const data={...sample,observedAt:new Date(now-min).toISOString()};
    return Response.json({feeds:[{id:"hrfco_water",status:calls===1?"error":"active",data:calls===1?undefined:data}]});
  });
  globalThis.document=Object.assign(new EventTarget(),{visibilityState:"visible"});
  globalThis.window={setTimeout:()=>1,clearTimeout:()=>{}};
  let a,b;
  const first=watchWater(x=>a=x),second=watchWater(x=>b=x);
  t.after(()=>{first();second();delete globalThis.document;delete globalThis.window});
  const step=async ms=>{
    now+=ms;
    document.dispatchEvent(new Event("visibilitychange"));
    await new Promise(resolve=>setImmediate(resolve));
  };
  await step(0);
  assert.equal(calls,1);
  assert.equal(a.reading,null);
  await step(min-1);
  assert.equal(calls,1);
  await step(1);
  assert.equal(calls,2);
  assert.equal(a.reading.currentLevel,1.23);
  assert.deepEqual(b.reading,a.reading);
  await step(10*min-1);
  assert.equal(calls,2);
  await step(1);
  assert.equal(calls,3);
});
