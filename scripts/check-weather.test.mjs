import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const read = path => readFileSync(new URL("../"+path,import.meta.url),"utf8");
const require = createRequire(import.meta.url);
const snapshot = JSON.parse(read("data/live.json"));
const now = Date.parse("2026-12-31T12:30:00+09:00");
const time = "2026-12-31T12:00:00+09:00";
// Only in-memory fixtures. Never load a real provider, key module or network cache.
function load(path,mocks={}) {
  const {outputText} = ts.transpileModule(read("src/"+path),{fileName:path,compilerOptions:{
    target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,
  }});
  const result={};
  const resolve=id=>id==="react/jsx-runtime" ? require(id) : mocks[id] ?? {};
  new Function("require","exports",outputText)(resolve,result);
  return result;
}
const status=load("lib/weather-status.ts");
const {WeatherPanel}=load("components/WeatherPanel.tsx",{
  "@/lib/weather-status":status, "@/lib/format":load("lib/format.ts"),
  "@/lib/live/water-reading":load("lib/live/water-reading.ts"),
});
const live = (code,air=null)=>load("lib/live/openmeteo.ts",{
  "@/lib/labels":load("lib/labels.ts"),
  "@/lib/data":{readDataJson:()=>snapshot},
  "@/lib/live/kma":{getKmaWeather:async()=>{throw Error("offline")}},
  "@/lib/live/cache":{cached:async key=>{
    if(key==="openmeteo-air")return air;
    if(code===undefined) throw Error("offline");
    return {weather_current:{time,temperature_2m:4,weather_code:code},weather_next_12h:[],days:[]};
  }},
}).getLiveWeather();
const render=(weather,air)=>renderToStaticMarkup(createElement(WeatherPanel,{weather,air}));
function fixed(t){t.mock.timers.enable({apis:["Date"],now})}

const openWeather = async (daily,hourly) => (await load("lib/live/openmeteo.ts",{
  "@/lib/labels":load("lib/labels.ts"),
  "@/lib/data":{readDataJson:()=>snapshot},
  "@/lib/live/kma":{getKmaWeather:async()=>{throw Error("offline")}},
  "@/lib/live/cache":{cached:async (key,ttl,fetch)=>key==="openmeteo-weather"?fetch():null},
  "@/lib/live/sanitize":{fetchJson:async()=>({current:{time,temperature_2m:8,weather_code:0},daily,hourly})},
}).getLiveWeather()).weather;

test("예보 순서가 바뀌어도 오늘과 내일을 날짜로 고르고 어제의 무더위를 제외한다",async t=>{
  fixed(t);
  const weather = await openWeather({
    time:["2026-12-30","2027-01-01","2026-12-31"],temperature_2m_max:[35,3,8],
    precipitation_probability_max:[60,0,101],
  });
  assert.deepEqual(weather.days,[{name:"오늘",tmn:null,tmx:8,pop:null},{name:"내일",tmn:null,tmx:3,pop:0}]);
  assert.doesNotMatch(render(weather),/무더위|35°/);
  const single = await openWeather({time:["2027-01-01"],temperature_2m_max:[33]});
  assert.equal(single.days[0].name,"내일");
  assert.doesNotMatch(render(single),/무더위/);
  assert.match(status.weatherBrief(single,undefined,true).source,/무더위쉼터/);
  const html=renderToStaticMarkup(createElement(WeatherPanel,{weather:single,tomorrow:true}));
  assert.match(html,/내일 최고기온이 33°C/);
  assert.doesNotMatch(html,/폭염주의보/);
});

test("기상청의 일부 시간 기온은 일 최저·최고로 표시하지 않는다",async t=>{
  fixed(t);
  const mock={
    "kma-ncst":[{category:"T1H",obsrValue:"8",baseDate:"20261231",baseTime:"1100"}],
    "kma-ultra":[],
    "kma-vilage":[{category:"TMP",fcstValue:"5",fcstDate:"20261231",fcstTime:"2300"},
      {category:"TMX",fcstValue:"3",fcstDate:"20270101",fcstTime:"1500"},
      {category:"TMN",fcstValue:"-4",fcstDate:"20270101",fcstTime:"0600"}],
  };
  const kma=load("lib/live/kma.ts",{"@/lib/live/cache":{cached:key=>mock[key]},"@/lib/live/proxy":{dataProxyBase:()=>true}});
  const weather=await kma.getKmaWeather();
  assert.deepEqual(weather.days,[{date:"20270101",name:"내일",tmn:-4,tmx:3,pop:null}]);
});

test("눈 예보는 현재 지도 효과와 분리하며 시간이 지나면 홈·상세에서 제외한다",async t=>{
  fixed(t);
  const weather=await openWeather({}, {time:["2026-12-31T13:00","2027-01-02T13:00"],weather_code:[71,71]});
  assert.equal(status.weatherKind(weather),"clear");
  assert.match(status.weatherBrief(weather,undefined,false).weatherSummary,/눈 예보/);
  assert.match(render(weather),/오늘 13:00에 눈 예보/);
  t.mock.timers.setTime(now+90*60_000);
  assert.doesNotMatch(render(weather),/13:00|빙판길/);
  assert.doesNotMatch(status.weatherBrief(weather,undefined,false).weatherSummary,/눈 예보/);
});

test("기상청 실황과 추정 대기값은 홈에서도 각각 만료되고 출처가 섞이지 않는다",async t=>{
  fixed(t);
  const weather={...(await live(71)).weather,source:"kma"};
  const air={time:"2026-12-31T13:00",pm10:120};
  assert.equal(status.weatherBrief(weather,air,false).source,"기상청");
  const brief=status.weatherBrief(weather,air,false,Date.parse(time)+3*3600_000);
  assert.match(brief.source,/미세 120㎍\/㎥ 추정/);
  assert.doesNotMatch(brief.weatherSummary,/눈/);
  assert.deepEqual((await live()).openmeteo.air_current,{});
});

test("하늘 상태 결측은 기온을 남기되 맑음 코드 0과 구분한다",async t=>{
  fixed(t);
  const {weather}=await live(null);
  assert.equal(weather.sky_code,null);
  assert.equal(weather.temp_c,4);
  assert.match(render(weather),/4°/);
  assert.doesNotMatch(render(weather),/미확인|날씨 코드/);
  assert.doesNotMatch(render(weather),/맑음/);
  assert.equal((await live(0)).weather.label,"맑음");
});
test("기상청 지난 눈 예보와 빈 일별 행을 현재 실황에 섞지 않는다",async t=>{
  fixed(t);
  const mock={
    "kma-ncst":[{category:"T1H",obsrValue:"-3",baseDate:"20261231",baseTime:"1100"}],
    "kma-ultra":[["SKY","1"],["PTY","3"]].map(([category,fcstValue])=>({category,fcstValue,fcstDate:"20261220",fcstTime:"0500"})),
    "kma-vilage":[],
  };
  const kma=load("lib/live/kma.ts",{"@/lib/live/cache":{cached:key=>mock[key]},"@/lib/live/proxy":{dataProxyBase:()=>true}});
  const weather=await kma.getKmaWeather();
  assert.deepEqual(weather.hourly,[]);
  assert.deepEqual(weather.days,[]);
  assert.equal(weather.sky,null);
  assert.equal(weather.temp_c,-3);
  assert.equal(kma.kmaSkyCode(0,weather.sky),null);
  assert.equal(kma.kmaSkyCode(0,1),0);
  assert.equal(kma.kmaSkyCode(3,null),71);
});
test("실황과 대기 실패 시 저장본을 현재로 표시하거나 지도에 눈 효과를 내지 않는다",async t=>{
  fixed(t);
  const {weather,openmeteo}=await live();
  const html=render(weather,openmeteo.air_current);
  assert.doesNotMatch(html,/맑음|㎍|시간별 예보|기상특보 확인/);
  assert.match(html,/현재 오산 날씨를 확인할 수 없어요/);
  assert.match(html,/에어코리아 측정값/);
  assert.doesNotMatch(status.todayWeatherLabel(weather),/맑음/);
  assert.equal(status.weatherKind({...weather,label:"눈"}),"clear");
  assert.equal(status.isCurrentWeather({source:"kma",observed_at:"2026-12-31T23:59"},Date.parse("2027-01-01T00:01+09:00")),false);
});
test("눈·비·더위에 맞는 안내와 공식 링크만 노출한다",async t=>{
  fixed(t);
  const snow=render((await live(71)).weather);
  assert.match(snow,/빙판길/);
  assert.doesNotMatch(snow,/수위 조회|무더위쉼터/);
  const rain=render((await live(61)).weather);
  assert.match(rain,/탑동대교/);
  assert.match(rain,/waterlevelList.do/);
  assert.doesNotMatch(rain,/빙판길/);
  const heat=render({... (await live(0)).weather,apparent_c:34});
  assert.match(heat,/무더위쉼터 찾기/);
  assert.doesNotMatch(heat,/폭염주의보|폭염경보/);
});
test("초미세가 낮아도 미세먼지 농도가 높으면 우선 노출하고 3시간 경과 자료는 제외한다",async t=>{
  fixed(t);
  const air={time,pm10:110,pm2_5:15};
  assert.equal(status.airSummary(air),"미세 110㎍/㎥");
  assert.equal(status.airSummary({...air,pm2_5:80}),"초미세 80㎍/㎥");
  assert.equal(status.airSummary(air,Date.parse(time)+10800000),"");
  assert.equal(status.airSummary(air,Date.parse(time)-1),"");
  const html=render((await live(0)).weather,air);
  assert.match(html,/미세먼지 추정 농도가 높아요/);
  assert.match(html,/오산시 측정소/);
});

test("내일 준비는 내일 기온을 먼저 보여 주고 오늘 정보를 분리한다",async t=>{
  fixed(t);
  const {weather}=await live(1);
  weather.days=[{name:"오늘",tmn:-4,tmx:6,pop:5},{name:"내일",tmn:-11,tmx:-2,pop:70}];
  const renderTomorrow=()=>renderToStaticMarkup(createElement(WeatherPanel,{weather,tomorrow:true}));
  const html=renderTomorrow();
  assert.match(html,/내일 오산 날씨[\s\S]*1월 1일 예보[\s\S]*최저 -11° · 최고 -2° · 강수 70%[\s\S]*지금 오산은/);
  assert.equal(html.split("-11°").length,2);
  weather.days.length=0;
  assert.match(renderTomorrow(),/내일 예보는 기상청/);
  assert.doesNotMatch(renderTomorrow(),/최고|맑음.*최저 -11/);
});

test("시청 격자 발표 시각 경계와 중계기의 요청 기준은 모든 분에서 일치한다",()=>{
  const {nextKmaIssue}=load("lib/live/kma.ts");
  const base=Date.parse("2027-01-01T00:00:00+09:00");
  for(const [feed,first,step] of [["ncst",40,60],["ultra",45,60],["vilage",130,180]]) {
    for(let m=0;m<1440;m++){
      const expected=base+(first+Math.max(0,1+Math.floor((m-first)/step))*step)*60000;
      assert.equal(nextKmaIssue(feed,base+m*60_000),expected);
      assert.equal(nextKmaIssue(feed,base+m*60_000+59_999),expected);
    }
  }
});
