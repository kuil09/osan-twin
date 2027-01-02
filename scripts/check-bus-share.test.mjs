// node --experimental-strip-types --test scripts/check-bus-share.test.mjs
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {test} from "node:test";
import {busShare} from "../src/lib/bus-share.ts";

const src=new URL("../src/",import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if (!ctx.parentURL?.startsWith(src.href) || (!id.startsWith("@/") && !id.startsWith(".")))return next(id,ctx);
    const url=id.startsWith("@/") ? new URL(id.slice(2),src) : new URL(id,ctx.parentURL);
    if (id.endsWith(".json"))return {url:url.href,shortCircuit:true,importAttributes:{type:"json"}};
    return next(url.href+".ts",ctx);
  },
});
const {GET}=await import("../src/app/api/bus-stops/route.ts");
const {stops,other_stops}=await (await GET()).json();
const all=stops.concat(other_stops);
const find=no=>all.find(stop=>stop.station_no===no);

test("같은 이름의 맞은편 승강장은 각자 단축번호와 노선별 다음 정류장을 알린다",()=>{
  const first=find("24379"), opposite=find("24380");
  assert.equal(first.name,opposite.name);
  for(const [stop,next,other] of [[first,"원동푸르지오후문","원동수자인아파트"],[opposite,"오산마을.한국마트","고현아이파크"]]){
    assert.deepEqual(busShare(stop),{
      category:"버스 정류장 · "+stop.station_no,
      facts:[
        {label:"53번",value:"다음 정류장 · "+next},
        {label:"5200번",value:"다음 정류장 · "+other},
        {label:"다른 노선",value:"53-1 · 7 · 8302"},
      ],
    });
  }
});

test("공통 방향과 노선 목록은 중복을 빼고 완전한 이름 단위로 줄인다",()=>{
  const routes=["1","2","3","4","5","6","7"," 1 ",""].map(route_no=>({route_no}));
  assert.deepEqual(busShare({routes,direction:"오산장터",station_no:"01234"}),{
    category:"버스 정류장 · 01234",
    facts:[{label:"다음 정류장",value:"오산장터"},{label:"경유 노선",value:"1 · 2 · 3 · 4 · 5 외 2개"}],
  });
  const card=busShare({routes,station_no:"223000267",directionExamples:[
    {route_no:"2",next_stop:"세마역"},{route_no:"2",next_stop:"오산역"},{route_no:"9",next_stop:"타 승강장"},
  ]});
  assert.equal(card.category,"버스 정류장");
  assert.equal(card.facts.length,2);
  assert.doesNotMatch(JSON.stringify(card),/223000267|오산역|타 승강장/);
  assert.deepEqual(busShare({routes:[]}),{category:"버스 정류장",facts:[]});
});

test("종점과 등록 위치는 승차 안내를 구분하고 추정 노선을 붙이지 않는다",()=>{
  const terminal=busShare(find("24377"));
  assert.equal(terminal.category,"버스 종점 · 24377");
  assert.deepEqual(terminal.facts[0],{label:"종착 노선",value:"7 · 7-5 · 9 · 21 외 7개"});
  assert.match(terminal.facts[1].value,/가까운 승차 정류장/);
  const listed=busShare(find("48631"));
  assert.deepEqual(listed.facts[0],{label:"경유 노선",value:"11-1가곡.남사 외 9개"});
  const info=busShare(find("24134"));
  assert.equal(info.facts.length,1);
  assert.match(info.facts[0].value,/경기버스에서 승차 여부/);
});

test("전체 정류장의 공유 자료는 공개된 정적 정보만 사용하고 최대 3행을 지킨다",()=>{
  assert.equal(stops.length,430);
  assert.equal(other_stops.length,22);
  for(const stop of all){
    const card=busShare(stop);
    assert.ok(card.category.endsWith(stop.station_no) && card.category.length<=15);
    assert.ok(card.facts.length>0 && card.facts.length<=3);
    for(const {label,value} of card.facts){
      assert.ok(label.trim() && label.length<=6 && value.trim() && value.length<=48);
      if(label.endsWith("노선"))assert.ok(value.length<=24);
    }
    assert.deepEqual(busShare({...stop,station_id:"not-public",lat:0,lon:0,dist_m:123,home:"우리집",pins:["private"],
      arrivals:[{route_name:"크게",predict_min:"2"}],arrivalAt:"2027-01-01T00:00:00Z",scheduleDate:"2027-01-02"}),card);
    assert.doesNotMatch(JSON.stringify(card),/집에서|도착 예정|\d+분 후|\d+정류장 전|GGB\d+/);
  }
});
