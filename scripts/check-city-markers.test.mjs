// node --experimental-strip-types --test scripts/check-city-markers.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { readFileSync } from "node:fs";

registerHooks({
  resolve(id,ctx,next) {
    if (id.endsWith(".json")) return {...next(id,ctx),importAttributes:{type:"json"}};
    if (id === "@/lib/service-day") return next(new URL("../src/lib/service-day.ts",import.meta.url).href,ctx);
    if (["../public-exposure","../clay-icons","../life-timing"].includes(id)) return next(id + ".ts",ctx);
    return next(id,ctx);
  },
});
const {cityMarkers, markerCaption, markerDetail, officialMapUrl}=await import("../src/lib/map/city-markers.ts");
const places=JSON.parse(readFileSync(new URL("../data/places.json",import.meta.url),"utf8")).items
  .map(item=>({...item,title:item.name,kind:"place",address:item.address ?? item.addr}));
const event={id:"event-id",kind:"event",title:"교육생 모집",place:"중앙동 행정복지센터",
  lat:37.15234,lon:127.07313,url:"https://www.osan.go.kr/csc/bbs/view.do?bIdx=279301&ptIdx=111&mId=0101020100"};
const markers=cityMarkers({places,events:[event],changes:[],programs:[],roads:[],waste:[],businesses:[]});

test("전체 지도에서 전용 모델이 있는 시장·도서관·공연장·주민센터를 다시 만들지 않음",()=>{
  for(const id of ["pl-001","pl-002","pl-003","pl-004","pl-005","pl-007"]) {
    assert.ok(places.some(p=>p.id===id));
    assert.ok(!markers.some(m=>m.id===id));
  }
  const shop=markers.find(m=>m.id==="pl-011");
  assert.equal(shop.kind,"shop");
  const detail=markerDetail(shop);
  assert.equal(detail.title,"미림헤어샵");
  assert.match(detail.lines[0],/성호대로 *25/);
  assert.match(detail.href,/^https:\/\/www\.osan\.go\.kr\//);
});

test("같은 장소의 행사는 시설과 별개로 유지하고 검증된 외부 원문만 노출",()=>{
  const detail=markerDetail(markers.find(m=>m.id===event.id));
  assert.equal(detail.title,event.title);
  assert.deepEqual(detail.lines,[event.place]);
  assert.equal(detail.href,event.url);
  for(const url of ["javascript:alert(1)","https://osan.go.kr.example.com/","https://user:pass@www.osan.go.kr/","http://www.osan.go.kr/","/dong/test"]) {
    assert.equal(officialMapUrl(url), undefined);
  }
});

test("정류장과 시장·문화유산의 이름이 같아도 표찰과 접근성 이름이 구분됨",()=>{
  for(const label of ["오색시장","궐리사.오산대학후문"]) {
    assert.equal(markerCaption({kind:"stop",label}),"정류장 · "+label);
    assert.equal(markerCaption({kind:"life",label}),label);
  }
});

test("도서관 마커는 하나이며 이용 기간과 제한 기간을 따로 안내한다", t=>{
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2027-02-19T00:00:00+09:00")});
  const source=JSON.parse(readFileSync(new URL("../src/lib/live/verified-notices.json",import.meta.url),"utf8"));
  const school=source.find(row=>row.id==="letter-unam-e-1352493");
  const rows=cityMarkers({places:[],events:[school],changes:[],programs:[],roads:[],waste:[],businesses:[]});
  assert.equal(rows.length,1);
  assert.equal(markerDetail(rows[0]).lines[0],"평일 이용 종료 2027.01.06 – 2027.02.18\n이용 제한 2027.02.19 – 2027.02.26");
});

test("시설별 공식 원문만 연결하고 날짜는 확인한 시각의 한국 날짜를 사용한다",()=>{
  for(const host of ["www.osansports.or.kr","www.osgwc.or.kr","www.odycenter.or.kr","onycc.or.kr",
    "english.osanmv.com","www.osanidream.or.kr","www.osanwelfare.co.kr"]){
    const url="https://"+host+"/info/1";
    assert.equal(officialMapUrl(url),url);
    for(const bad of [host+".example.com","unknown."+host,host+":8080","user@"+host]){
      assert.equal(officialMapUrl("https://"+bad+"/info/1"),undefined);
    }
  }
  const dated={...event,source:"오산시",checked_at:"2026-12-31T15:01:00Z"};
  const rows=cityMarkers({places:[],events:[dated,{...dated,checked_at:"2027-02-29"}],changes:[],programs:[],roads:[],waste:[],businesses:[]});
  assert.equal(markerDetail(rows[0]).lines.at(-1),"오산시 · 2027.01.01 확인");
  assert.equal(markerDetail(rows[1]).lines.at(-1),"오산시");
});
