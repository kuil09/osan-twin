// node --experimental-strip-types --test scripts/check-home-pins.test.mjs
import assert from "node:assert/strict";
import {registerHooks} from "node:module";
import {test} from "node:test";

const src=new URL("../src/",import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if(!ctx.parentURL?.startsWith(src.href) || (!id.startsWith(".")&&!id.startsWith("@/"))) return next(id,ctx);
    const url=id.startsWith("@/")?new URL(id.slice(2),src):new URL(id,ctx.parentURL);
    if(url.pathname.endsWith(".json")) return {url:url.href,shortCircuit:true,importAttributes:{type:"json"}};
    return next(url.href+(url.href.endsWith(".ts")?"":".ts"),ctx);
  }
});
const {stopDirectory,stopMarkers,stopsFrom,homePlatform,otherPlatform,alternatives,stopKey}=await import("../src/lib/stop-directory.ts");
const {pinIds,togglePin,savePins}=await import("../src/lib/home-pins.ts");
const {mapPosts,safeDuringOutage}=await import("../src/lib/live/map-posts.ts");
const stop=(n,name,lon,extra={})=>({name,lat:37.15,lon,station_id:String(223000000+n),station_no:String(24000+n),routes:[],...extra});
const main=stop(1,"역 앞",127.071), second=stop(2,"역앞",127.072);
const other=stop(3,"학교 앞",127.0711),far=stop(4,"역 앞",127.09),next=stop(5,"시장",127.0902);
const terminal=stop(6,"종점",127.07,{boarding:"terminal",terminal_routes:["55"]});
const directory={stops:[second,main,other,far,next],other_stops:[terminal]};

test("집을 옮겨도 정류장 ID와 목록은 그대로이고 가까운 순서만 변한다",()=>{
  const all=stopDirectory(directory,{stop:other,stops:[main]});
  assert.equal(all.length,6);
  const rendered=stopMarkers(all);
  assert.equal(new Set(rendered.map(m=>m.id)).size,6);
  assert.ok(rendered.every(m=>m.kind==="stop" && m.lines[0].startsWith("정류장 24")));
  const here=stopsFrom(all,main),away=stopsFrom(all,far);
  assert.equal(homePlatform(here,[]).station_id,main.station_id);
  assert.equal(otherPlatform(here,homePlatform(here,[]),[]).station_id,second.station_id);
  assert.equal(homePlatform(away,[]).station_id,far.station_id);
  assert.equal(homePlatform(away,[stopKey(terminal),stopKey(second)]).station_id,second.station_id);
  assert.equal(otherPlatform(here,main,[stopKey(main),stopKey(far)]).station_id,far.station_id);
  assert.equal(otherPlatform(here,far,[]).station_id,main.station_id);
  assert.equal(homePlatform(stopsFrom([terminal],main),[]),undefined);
  assert.deepEqual(stopDirectory(null,{stop:main,stops:[main,second]}),[main,second]);
});

test("다른 동네·집 미등록 시 선택한 정류장에서 다른 승강장까지의 거리와 순서를 구한다",()=>{
  const rows=stopsFrom(stopDirectory(directory),main);
  const chosen=rows.find(s=>s.station_id===far.station_id);
  for(const home of [true,false]){
    const choices=alternatives(rows,chosen,home);
    assert.deepEqual(choices.map(stopKey),[stopKey(next)]);
    assert.ok(home ? choices[0].dist_m>900 : choices[0].dist_m<30);
  }
  assert.ok(!alternatives(rows,rows[0],true).some(s=>s.boarding || s.station_id===far.station_id));
});

test("브라우저에는 장소 키만 저장하고 중복·잘못된 값·저장 실패를 처리한다",()=>{
  for(const input of ["",null,"{}","[]","bad","123"]) assert.deepEqual(pinIds(input),[]);
  const first=stopKey(main),other=stopKey(second);
  assert.deepEqual(pinIds(JSON.stringify([null,7,first,first,"stop:1","집",{},other])),[first,other]);
  const storage=new Map();
  globalThis.window=new EventTarget();
  globalThis.localStorage={getItem:k=>storage.get(k)??null,setItem:(k,x)=>storage.set(k,x),removeItem:k=>storage.delete(k)};
  try{
    for(const key of [first,other,"site:osan-station","clinic:A12345","pharmacy:C23456"]) assert.ok(togglePin(key));
    assert.equal(storage.size,1);
    assert.deepEqual(pinIds(storage.get("osan-home-pins")),[first,other,"site:osan-station","clinic:A12345","pharmacy:C23456"]);
    assert.ok(togglePin(first));
    assert.ok(!storage.get("osan-home-pins").includes(first));
    assert.equal(togglePin("https://example.com"),false);
    localStorage.setItem=()=>{throw Error("blocked")};
    assert.equal(togglePin(other),false);
    assert.ok(storage.get("osan-home-pins").includes(other));
    assert.ok(savePins([]));
    assert.equal(storage.size,0);
  }finally{delete globalThis.localStorage;delete globalThis.window}
});

test("공개 장소명만 연결하고 14일 내 장소별 최신 글과 정정·취소를 우선한다",()=>{
  const now=new Date("2027-01-01T03:00:00+09:00");
  const row=(n,date,title,mentions,time="10:30")=>({url:"https://blog.naver.com/osan_si/"+n,source:"오산시 공식 블로그",date,time,title,mentions});
  const posts=mapPosts([
    row(1,"2026-12-31","해맞이 행사",["독산성과 세마대지"]),
    row(2,"2026-12-31","해맞이 행사 취소",["독산성과 세마대지"],"11:00"),
    row(3,"2026-12-31","공개 노선",["오산역","세마역","오산역","개인 주택","대원2동"]),
    row(4,"2027-01-01","아직 게시 전",["오산시청"]),row(5,"2026-12-18","만료",["오산시청"]),
    {...row(6,"2026-12-30","외부 URL",["오산시청"]),url:"https://blog.naver.com.evil.example/osan_si/6"},
  ],now);
  assert.deepEqual(posts.map(s=>s.name),["독산성과 세마대지","오산역","세마역"]);
  assert.equal(posts[0].title,"해맞이 행사 취소");
  assert.equal(new Set(posts.map(s=>s.id)).size,3);
  assert.ok(posts.every(s=>s.lat&&s.lon&&!s.mentions));
});

test("신정 휴관과 해맞이 취소·원 공고를 한국 자정에 함께 내리고 뒤늦은 재홍보로 취소를 덮지 않는다",()=>{
  const row=(n,title,name,date="2026-12-31")=>({title,date,url:"https://blog.naver.com/osan_si/"+n,mentions:[name]});
  const place="독산성과 세마대지";
  const rows=[
    row(1,"2027년 독산성 해맞이 공식 행사 취소 안내",place,"2026-12-30"),
    row(2,"2027년 정미년 독산성 해맞이 행사",place),
    row(3,"2026년 마지막 해넘이 · 2027년 새해 첫 해돋이 시간",place),
    row(4,"오산아이드림센터 2027년 1월 1일 신정 휴관 안내","오산아이드림센터","2026-12-30"),
    row(5,"1월 1일(금)~3일 휴관 안내","오산시청"),
  ];
  const before=new Date("2027-01-01T23:59:59.999+09:00"),after=new Date(+before+1);
  const cards=mapPosts(rows,before);
  assert.equal(cards.length,3);
  assert.match(cards.find(card=>card.name===place).title,/취소/);
  assert.equal(cards.find(card=>card.name===place).through,"2027-01-01");
  assert.deepEqual(mapPosts(rows,after).map(card=>card.through),["2027-01-03"]);
  assert.equal(mapPosts(rows,new Date("2027-01-04T00:00:00+09:00")).length,0);
  assert.equal(safeDuringOutage(rows[0].title),true);
  assert.equal(safeDuringOutage(rows[1].title),false);
  assert.equal(safeDuringOutage(rows[2].title),false);
  assert.equal(safeDuringOutage("산업단지 통근버스 노선"),true);
});
