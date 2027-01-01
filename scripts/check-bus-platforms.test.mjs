// Offline JSX checks with real, directed route shapes. No GBIS requests.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";

const src=new URL("../src/",import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if (!ctx.parentURL?.startsWith(src.href)) return next(id,ctx);
    if (id.endsWith(".css")) return {url:"data:text/javascript,export default {}",shortCircuit:true};
    if (id==="next/image")
      return {url:"data:text/javascript,export default ()=>null",shortCircuit:true};
    if (id.endsWith(".json")) return {...next(id,ctx),importAttributes:{type:"json"}};
    if (id.startsWith("@/")) return next(new URL(id.slice(2)+".ts",src).href,ctx);
    if (id.startsWith(".")) return next(id+(id==="./SharePlace"?".tsx":".ts"),ctx);
    return next(id,ctx);
  },
  load(url,ctx,next) {
    if (!url.endsWith(".tsx")) return next(url,ctx);
    const source=ts.transpileModule(readFileSync(new URL(url),"utf8"),{
      compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext,jsx:ts.JsxEmit.ReactJSX},
    }).outputText;
    return {source,format:"module",shortCircuit:true};
  },
});
const {BusPanel}=await import("../src/components/BusPanel.tsx");
const {platformDirection,stationTimetable}=await import("../src/lib/live/bus-schedule.ts");
const {loadBoardingStops}=await import("../src/lib/boarding-stops.ts");
const {stops}=await loadBoardingStops();
const time=new Date("2027-01-04T08:00:00+09:00");

async function platform(id,number,dist_m) {
  const raw=stops.find(s=>s.station_id===id);
  const {routes}=await stationTimetable(id,time,true);
  assert.equal(raw.station_no,number);
  assert.deepEqual(raw.directionExamples,platformDirection(routes).directionExamples);
  const stop={...raw,dist_m};
  const next_stop=routes.find(r=>r.route_no==="7").next_stop;
  const data={routes,arrivalStatus:"ok",arrivalAt:time.toISOString(),arrivals:[{route_name:"7",next_stop,predict_min:"3"}]};
  return {stop,data};
}
const first=await platform("223000267","24379",37);
const other=await platform("223000268","24380",54);
const third={...stops.find(s=>s.station_id==="223000013"),dist_m:44};
const render=props=>renderToStaticMarkup(createElement(BusPanel,{
  stops:[third,other.stop,first.stop,other.stop],onSelect:()=>assert.fail("render must not select a platform"),...props,
}));
const visible=html=>html.replace(/<[^>]*>/g," ");

test("같은 대우푸르지오 두 승강장을 첫 화면에서 구분하고 선택한 쪽의 경로만 연결한다",()=>{
  assert.equal(first.stop.name,other.stop.name);
  assert.deepEqual(first.stop.routes,other.stop.routes);
  for (const [item,opposite,target,wrong] of [
    [first,other,"원동푸르지오후문","오산마을.한국마트"],
    [other,first,"오산마을.한국마트","원동푸르지오후문"],
  ]) {
    const html=render(item);
    const [picker,result]=html.split('class="bus-results"');
    assert.match(picker,/집 근처 정류장/);
    const buttons=picker.match(/<button [^>]*data-station-id="[^"]+"[^>]*>/g);
    assert.equal(buttons.length,2);
    assert.ok(buttons[0].includes(item.stop.station_id) && buttons[0].includes('aria-pressed="true"'));
    assert.ok(buttons[1].includes(opposite.stop.station_id) && buttons[1].includes('aria-pressed="false"'));
    assert.match(picker,/다른 승강장 1곳 더 보기/);
    assert.equal(picker.includes(third.name),false);
    for (const number of ["24379","24380"]) assert.ok(picker.includes("정류장 "+number));
    assert.match(picker,/노선별 방향 · 다음 정류장/);
    assert.match(picker,/집에서 직선 37m/);
    assert.match(picker,/집에서 직선 54m/);
    assert.ok(picker.includes(target) && picker.includes(wrong));
    const next=result.match(/<li class="journey-next">.*?<\/li>/g)?.join("") ?? "";
    assert.ok(next.includes(target) && !next.includes(wrong),next);
    assert.ok(result.includes("타는 곳 · "+item.stop.station_no));
    assert.ok(result.includes(","+item.stop.lat+","+item.stop.lon));
    assert.doesNotMatch(visible(html),/22300026[78]/);
  }
});

test("지도에서 열면 집 기준 표기와 선택 지점 0m를 숨기고, 먼 곳에는 집 근처라는 제목을 쓰지 않는다",()=>{
  const stop={...first.stop,dist_m:0,station_no:undefined};
  const html=render({...first,stop,home:false});
  assert.doesNotMatch(visible(html),/집 근처|집에서|직선 0m|223000267|24379/);
  assert.match(html,/선택한 곳에서 직선 54m/);
  const far=render({...first,stop:{...stop,station_no:stop.station_id,dist_m:4030},selectedNearby:false,
    pinControl:createElement("button",null,"정류장 고정")});
  assert.doesNotMatch(visible(far),/집 근처|223000267/);
  assert.match(far,/정류장 고정/);
  assert.match(far,/집에서 직선 4030m/);
});

test("하나의 승강장은 더 보기 없이 정류장 번호와 방향으로 도착 정보 재확인을 돕는다",()=>{
  const html=render({stop:{...first.stop,direction:"원동푸르지오후문",directionExamples:undefined},
    stops:[first.stop],data:{arrivalStatus:"unavailable",routes:[],arrivals:[]}});
  assert.match(html,/다음 정류장 · 원동푸르지오후문 방향/);
  assert.match(html,/경기버스에서 ‘24379’ 검색/);
  assert.doesNotMatch(html,/더 보기/);
  assert.equal(html.match(/<button [^>]*data-station-id=/g)?.length,1);
});
