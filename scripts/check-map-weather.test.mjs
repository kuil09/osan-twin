import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import ts from "typescript";

function load(file, dependencies = {}, env = {}) {
  const code = readFileSync(new URL("../src/lib/" + file + ".ts", import.meta.url),"utf8");
  const { outputText } = ts.transpileModule(code, { compilerOptions: {
    module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022,
  }});
  const result = {};
  new Function("require","exports", ...Object.keys(env), outputText)(
    id => { assert.ok(id in dependencies, id); return dependencies[id]; }, result, ...Object.values(env));
  return result;
}
const status = load("weather-status");
const { mapWeatherProps: props, mapWeatherExpiresAt: expires } = status;
const time = "2027-01-01T09:00:00+09:00";
const start = Date.parse(time);
const kma = {source:"kma",observed_at:time, label:"비", wind_ms:4, kma_pty:1,
  precipitation_mm:1,precipitation_interval_s:3600, hourly:[],days:[]};
const model = {source:"openmeteo",observed_at:time, label:"비", wind_kmh:14.4,
  precipitation_mm:.25,precipitation_interval_s:900,sky_code:67};
const dry = {weather:"clear",weatherStrength:0,windMs:0};

test("기상청 강수형태 및 WMO 어는 비, 비·눈 혼합을 구별한다",()=>{
  for (const [pty,kind] of [[1,"rain"],[2,"sleet"],[3,"snow"],[4,"rain"],[5,"rain"],[6,"sleet"],[7,"snow"]]) {
    assert.equal(props({...kma,kma_pty:pty},start).weather,kind);
  }
  assert.equal(props({...kma,kma_pty:undefined,label:"비/눈"},start).weather,"sleet");
  assert.equal(props(model,start).weather,"rain");
  assert.equal(props({...model,sky_code:85},start).weather,"snow");
  assert.equal(props({...model,sky_code:3},start).weather,"cloud");
  assert.equal(props({...model,sky_code:0,hourly:[{label:"눈",pop:100}]},start).weather,"clear");
});

test("현재 강수 집계 간격과 풍속 단위를 맞추고 그래픽 강도만 제한한다",()=>{
  assert.deepEqual(props(kma,start),{weather:"rain",windMs:4,weatherStrength:.5});
  assert.deepEqual(props(model,start),props(kma,start));
  assert.equal(props({...model,precipitation_mm:100},start).weatherStrength,1);
  assert.ok(props({...model,precipitation_mm:0},start).weatherStrength < .5);
  assert.equal(props({...model,precipitation_interval_s:null},start).weatherStrength,.5);
  assert.equal(props({...kma,wind_ms:-999},start).windMs,0);
});

test("스냅샷·미래 자료·자정 경계·원천별 만료 이후 바람과 강수 효과를 제거한다",()=>{
  for (const [view,ttl] of [[kma,120],[model,45]]) {
    const end=start+ttl*60_000;
    assert.equal(expires(view),end);
    assert.equal(props(view,end-1).weather,"rain");
    assert.deepEqual(props(view,end),dry);
    assert.deepEqual(props(view,start-1),dry);
  }
  assert.deepEqual(props({...kma,source:"snapshot"},start),dry);
  assert.deepEqual(props({...kma,observed_at:"invalid"},start),dry);
  const midnight=Date.parse("2027-01-02T00:00:00+09:00");
  const late={...kma,observed_at:"2027-01-01T23:00:00+09:00",temp_c:35,
    days:[{name:"오늘",tmx:36},{name:"내일",tmx:37}],hourly:[{label:"눈",validAt:"2027-01-02T01:00:00+09:00"}]};
  assert.deepEqual(props(late,midnight),props(kma,start));
  assert.equal(props(late,midnight+40*60_000-1).weather,"rain");
  assert.deepEqual(props(late,midnight+40*60_000),dry);
  assert.equal(props({...late,label:"눈",kma_pty:undefined},midnight).weather,"snow");
  assert.equal(status.weatherKind(late,midnight),"clear");
  const outlook=status.weatherOutlook(late,midnight);
  assert.equal(outlook.current,false);
  assert.equal(outlook.tomorrow,undefined);
  assert.equal(outlook.snowTime,undefined);
  assert.equal(outlook.hot,false);
  assert.equal(status.weatherBrief(late,undefined,true,midnight).weatherSummary,"내일 예보 보기");
  assert.deepEqual(props({...model,observed_at:"2027-01-01T23:45:00+09:00"},midnight),dry);
  assert.deepEqual(props({...late,observed_at:"2027-01-01T22:00:00+09:00"},midnight),dry);
});

test("실제 공급자 응답 모양에서 현재 자료만 매핑하며 스냅샷 풍속은 섞지 않는다",async()=>{
  const snapshot = JSON.parse(readFileSync(new URL("../data/live.json",import.meta.url),"utf8"));
  const payload = async observation => load("live/openmeteo", {
    "@/lib/data":{readDataJson:async()=>snapshot},
    "@/lib/labels":load("labels"),
    "@/lib/live/kma":{getKmaWeather:async()=>{if (!observation) throw Error("offline");return observation;}, kmaSkyCode:()=>67},
    "@/lib/live/cache":{cached:async key=>key==="openmeteo-weather" ? {
      weather_current:{time,temperature_2m:2,interval:900,weather_code:67,precipitation:.25,wind_speed_10m:14.4},
      weather_next_12h:[],days:[]
    }:null},
    "@/lib/live/sanitize":{},
  }).getLiveWeather();
  const {weather} = await payload({...kma,pty:2,rain_mm:1,label:"비/눈"});
  assert.equal(weather.estimated,false);
  assert.deepEqual(props(weather,start),{weather:"sleet",weatherStrength:.5,windMs:4});
  const alt=await payload();
  assert.equal(alt.weather.estimated,true);
  assert.deepEqual(props(alt.weather,start),props(model,start));
});

test("홈과 지도의 공개 요청을 공유하고 숨긴 동안 만료되면 복귀 시 갱신한다",async t=>{
  t.mock.timers.enable({apis:["Date","setTimeout"],now:start});
  const doc=Object.assign(new EventTarget(),{visibilityState:"visible",hidden:false});
  const win=Object.assign(new EventTarget(),{setTimeout,clearTimeout});
  let calls=0;
  const env={document:doc,window:win,fetch:async url=>{
    assert.equal(url,"/api/live");
    calls++;
    return {ok:true,json:async()=>({weather:model})};
  }};
  const cache=load("live/client-cache",{},env);
  const cleanup=[];
  let refresh=0;
  const {useMapWeather}=load("live/use-map-weather",{
    "@/lib/weather-status":status,"./client-cache":cache,
    react:{useEffect:fn=>cleanup.push(fn()),useState:initial=>initial===0?[0,()=>refresh++]:[{weather:model},()=>{}]},
  },env);
  const settled=()=>new Promise(resolve=>setImmediate(resolve));
  useMapWeather();useMapWeather();
  await settled();
  assert.equal(calls,1);
  doc.hidden=true;doc.visibilityState="hidden";
  doc.dispatchEvent(new Event("visibilitychange"));
  t.mock.timers.tick(45*60_000);
  assert.equal(refresh,0);
  doc.hidden=false;doc.visibilityState="visible";
  doc.dispatchEvent(new Event("visibilitychange"));
  await settled();
  assert.equal(calls,2);
  assert.equal(refresh,2);
  for (const stop of cleanup) stop?.();
  t.mock.timers.tick(60*60_000);
  assert.equal(calls,2);
});

test("기상청 요청이 모두 지연돼도 20초 안에 대체 예보와 대기값을 함께 받을 여유를 둔다",async()=>{
  const snapshot = JSON.parse(readFileSync(new URL("../data/live.json",import.meta.url),"utf8"));
  const times = [];
  const deps = {
    "@/lib/live/cache":{cached:async (key,ttl,loader)=>loader()},
    "@/lib/live/sanitize":{fetchJson:async (url,limit)=>{
      times.push({url,limit});
      if (url.includes("/kma/")) throw Error("timeout");
      if (url.includes("air-quality")) return {current:{time,pm10:8}};
      return {current:{time,temperature_2m:3,interval:900,precipitation:.2,weather_code:61}};
    }},
  };
  const provider = load("live/kma",{
    ...deps, "@/lib/live/keys":{}, "@/lib/live/proxy":{dataProxyBase:()=>"local",proxyUrl:path=>path},
  });
  const payload = await load("live/openmeteo",{
    ...deps, "@/lib/live/kma":provider, "@/lib/labels":load("labels"),
    "@/lib/data":{readDataJson:async()=>snapshot},
  }).getLiveWeather();
  assert.equal(payload.weather.source,"openmeteo");
  assert.equal(payload.openmeteo.air_current.pm10,8);
  assert.equal(times.length,5);
  const kma=times.filter(x=>x.url.includes("/kma/"));
  assert.equal(kma.length,3);
  const batch = Math.max(...kma.map(x=>x.limit));
  const forecast = times.find(x=>x.url.includes("/forecast")).limit;
  const air = times.find(x=>x.url.includes("air-quality")).limit;
  assert.ok(Math.max(batch+forecast,air)<=15_000);
});

test("운영 호스트만 공용 기상청 중계를 쓰고 일부 예보 실패에도 실황을 보존한다",async t=>{
  t.mock.timers.enable({apis:["Date"],now:start+30*60_000});
  const env={VERCEL_ENV:"production"};
  const visited=[];
  let baseTime="0900",baseDate="20270101",direct="";
  const provider=load("live/kma",{
    "@/lib/live/keys":{kmaKey:()=>direct},
    "@/lib/live/proxy":load("live/proxy",{},{process:{env}}),
    "@/lib/live/cache":{cached:async (key,ttl,fn)=>fn()},
    "@/lib/live/sanitize":{fetchJson:async url=>{
      const {hostname,pathname}=new URL(url);
      visited.push([hostname,pathname]);
      if (!/ncst$/i.test(pathname)) throw Error("forecast offline");
      const item=[["T1H","-2"],["WSD","1.5"],["PTY","3"],["RN1","0.4"]].map(([category,obsrValue])=>({
        category,obsrValue,baseDate,baseTime,
      }));
      return {response:{header:{resultCode:"00"},body:{items:{item}}}};
    }},
  });
  const map="osan-twin.vercel.app";
  for (const host of ["",map+".example","localhost","other.vercel.app"]) await assert.rejects(provider.getKmaWeather(host));
  env.DATA_PROXY_BASE="";
  await assert.rejects(provider.getKmaWeather(map));
  delete env.DATA_PROXY_BASE;
  env.VERCEL_ENV="preview";
  await assert.rejects(provider.getKmaWeather(map));
  assert.deepEqual(visited,[]);
  env.VERCEL_ENV="production";
  const weather=await provider.getKmaWeather(map+":443");
  assert.equal(weather.label,"눈");
  assert.equal(weather.pty,3);
  assert.equal(weather.wind_ms,1.5);
  assert.equal(weather.rain_mm,.4);
  assert.deepEqual(weather.days,[]);
  assert.deepEqual(weather.hourly,[]);
  assert.equal(visited.length,3);
  for(const [host] of visited) assert.equal(host,"osan-twin-data.under-09.workers.dev");
  baseTime="0700";
  await assert.rejects(provider.getKmaWeather(map),/최근 기상청/);
  baseTime="1000";
  await assert.rejects(provider.getKmaWeather(map),/최근 기상청/);
  baseTime="0900";baseDate="20261232";
  await assert.rejects(provider.getKmaWeather(map),/최근 기상청/);
  baseDate="20270101";
  direct="test-fixture";
  await provider.getKmaWeather(map);
  assert.equal(visited.at(-1)[0],"apihub.kma.go.kr");
  env.DATA_PROXY_BASE="https://relay.example/";
  await provider.getKmaWeather(map);
  assert.equal(visited.at(-1)[0],"relay.example");
});
