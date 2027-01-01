// Offline route-panel checks. No remote timetable or arrival calls.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {registerHooks} from "node:module";
import {test} from "node:test";
import {createElement} from "react";
import {renderToStaticMarkup} from "react-dom/server";
import ts from "typescript";

const src=new URL("../src/",import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if (!ctx.parentURL?.startsWith(src.href)) return next(id,ctx);
    if (id.endsWith(".css")) return {url:"data:text/javascript,export default {}",shortCircuit:true};
    if (id==="next/image") return {url:"data:text/javascript,export default ()=>null",shortCircuit:true};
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
const {stationTimetable}=await import("../src/lib/live/bus-schedule.ts");
const {loadBoardingStops}=await import("../src/lib/boarding-stops.ts");
const {stops}=await loadBoardingStops();
const now=new Date("2027-01-04T08:00:00+09:00");
const route={
  id:"test-a",route_no:"7",origin:"처음",destination:"종점",next_stop:"다음역",
  journey:{before:["처음","중간","직전"],after:["다음역","중간2","종점"]},
  first:"06:20",last:"22:35",interval_min:12,interval_max:23,
};
const eta={route_id:route.id,route_name:"7",predict_min:"3",remain_stops:"2",vehicle_type:"저상버스"};
function render(line,arrival=eta,extra={}) {
  return renderToStaticMarkup(createElement(BusPanel,{
    stop:{station_id:"223000267",station_no:"24379",name:"대우푸르지오",routes:[line],dist_m:42},
    onSelect:()=>assert.fail("unexpected platform switch"),
    data:{routes:[line],arrivalStatus:"ok",arrivalAt:now.toISOString(),arrivals:[arrival],...extra},
  }));
}
const path=html=>html.match(/<ol class="bus-journey".*?<\/ol><\/div>/)?.[0];

test("노선도는 직전→탑승→다음 순서에 맞추고 숨긴 승차 지점 수와 기점 시각을 밝힌다",()=>{
  const html=render(route);
  assert.match(html,/aria-label="대우푸르지오 공유하기"/);
  assert.match(path(html),/이전 2곳 보기.*직전.*타는 곳 · 24379.*대우푸르지오.*3분 후.*2정류장 전.*다음역.*경유 1곳 보기.*종점/);
  assert.match(html,/저상버스.*노선도 보기.*3분 후/);
  assert.match(html,/12–23분 간격.*처음 출발.*첫차.*06:20.*막차.*22:35/);
  assert.doesNotMatch(path(html),/06:20|22:35/);
});

test("같은 번호라도 다른 ID, 미확인 ID, 다른 번호라면 도착 예측을 노선도에 섞지 않는다",()=>{
  for(const change of [{route_id:"test-b"},{route_id:undefined},{route_name:"7-1"}]){
    const html=render(route,{...eta,...change});
    assert.match(html,/3분 후/);
    assert.doesNotMatch(html,/노선도 보기/);
    assert.doesNotMatch(path(html),/3분 후|2정류장 전/);
  }
  assert.doesNotMatch(render(route,{...eta,predict_min:null}),/곧 도착/);
  assert.doesNotMatch(render(route,eta,{arrivalStatus:"stale"}),/3분 후/);
});

test("짧은 구간, 기점 승차 및 방향 미확정은 없는 정류장을 만들지 않는다",()=>{
  const two={...route,journey:{before:[],after:["종점"]},next_stop:"종점"};
  assert.equal(path(render(two)).match(/종점/g).length,1);
  assert.doesNotMatch(path(render(two)),/이전|경유 0곳/);
  const empty=render({id:route.id,route_no:"7"});
  assert.match(path(empty),/방향 확인/);
  assert.doesNotMatch(path(empty),/직전|다음역|종점/);
});

test("실제 대우푸르지오 7번 승강장은 진행 방향이 서로 뒤집혀 보인다",async()=>{
  for(const [station,previous,next] of [
    ["223000267","오산마을.한국마트","원동푸르지오후문"],
    ["223000268","원동푸르지오후문","오산마을.한국마트"],
  ]){
    const stop=stops.find(s=>s.station_id===station);
    const {routes}=await stationTimetable(station,now,true);
    const line=routes.find(r=>r.route_no==="7");
    const html=renderToStaticMarkup(createElement(BusPanel,{
      stop:{...stop,dist_m:12},onSelect:()=>{},data:{routes:[line],arrivalStatus:"ok",arrivals:[]},
    }));
    const diagram=path(html);
    assert.equal(line.next_stop,next);
    assert.ok(diagram.includes(previous) && diagram.includes(next));
    assert.ok(diagram.indexOf(previous)<diagram.indexOf(stop.name) && diagram.indexOf(stop.name)<diagram.indexOf(next));
    assert.match(diagram,new RegExp("타는 곳 · "+stop.station_no));
  }
});

test("도시 전체 승차 정류장의 진행 구간은 확인된 다음 정류장과 종점까지만 잇는다",async()=>{
  let checked=0;
  for (const stop of stops) {
    const {routes}=await stationTimetable(stop.station_id,now,true);
    for(const r of routes){
      if (!r.journey) continue;
      const {before,after}=r.journey;
      assert.equal(after[0],r.next_stop,stop.name+" "+r.route_no);
      assert.equal(after.at(-1),r.destination,stop.name+" "+r.route_no);
      assert.ok([...before,...after].every(n=>typeof n==="string" && n.trim()));
      checked++;
    }
  }
  assert.ok(checked>0);
});
