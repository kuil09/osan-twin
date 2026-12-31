// node --experimental-strip-types --test scripts/check-map-post.test.mjs
import {test} from "node:test";
import assert from "node:assert/strict";
import {compactHeadline, focusedPost, postDelay, postIdle, postSlot} from "../src/lib/map/post-label.ts";

const today="2027-01-01";
const first={id:"a",lon:0,lat:0,date:"2026-12-31",title:"행사 안내",name:"시청"};
const next={...first,id:"b",date:today,time:"10:10"};
const far={...first,id:"c",lon:1000};
const pick=(rows,x=0,radius=920)=>focusedPost(rows,{x,z:0},radius,(x,z)=>({x,z}),today);

test("같은 장소는 최신 글 하나만 선택하고 줌아웃 또는 다른 동 이동 시 이전 위치를 버린다",()=>{
  assert.equal(pick([first,next,{...next,time:"10:00"},{...next,date:"2027-01-02"}]),next);
  assert.equal(pick([next,far],990),far);
  assert.equal(pick([next,far],500),undefined);
  assert.equal(pick([{...next,through:"2026-12-31"}]),undefined);
  assert.equal(pick([first],0,951),undefined);
  assert.equal(pick([first],0,950),first);
  assert.equal(pick([first],50,180),undefined);
  assert.equal(pick([{...first,name:""},{...first,lon:NaN},{...first,title:" "}]),undefined);
  assert.equal(pick([]),undefined);
});

test("카메라가 450ms 멈춰야 한 번 표시하고 버스 프레임으로 지연을 연장하지 않는다",t=>{
  t.mock.timers.enable({apis:["setTimeout"]});
  let draws=0;
  const idle=postIdle(()=>draws++);
  assert.equal(postDelay,450);
  assert.equal(idle.settled("A"),false);
  t.mock.timers.tick(449);
  assert.equal(idle.settled("B"),false);
  t.mock.timers.tick(300);
  assert.equal(idle.settled("B"),false);
  assert.equal(draws,0);
  t.mock.timers.tick(150);
  assert.equal(draws,1);
  assert.equal(idle.settled("B"),true);
  idle.settled("C");
  idle.reset();
  t.mock.timers.tick(500);
  assert.equal(draws,1);
  assert.equal(idle.settled("C"),false);
  idle.reset();
});

test("320·390·1280 화면에서 집·교통·기존 레이블에 겹치면 자리를 양보한다",()=>{
  for(const w of [320,390,1280]){
    const x=w/2,y=340;
    const blocked=[
      {left:0,right:w,top:0,bottom:200},
      {left:x-80,right:x+80,top:y-80,bottom:y+7},
      {left:0,right:w,top:530,bottom:700},
    ];
    const card=postSlot(x,y,w,700,blocked);
    assert.ok(card.below);
    assert.ok(card.left>=12 && card.left+card.width<=w-12);
    assert.ok(card.top>y+7 && card.top+76<530);
    assert.equal(card.left+card.tail,x);
    assert.equal(postSlot(x,y,w,700,[...blocked,{left:0,right:w,top:y,bottom:530}]),undefined);
    assert.equal(postSlot(-1,y,w,700,[]),undefined);
    assert.equal(postSlot(x,720,w,700,[]),undefined);
  }
});

test("실제 정류장과 공원 사이 여유 공간을 사용하고 한 줄 요약은 마지막으로 선택한다",()=>{
  const bounds=[
    {left:12,right:378,top:50,bottom:286},
    {left:264,right:336,top:337,bottom:367},
    {left:175,right:262,top:487,bottom:524},
    {left:28,right:112,top:566,bottom:597},
    {left:12,right:378,top:697,bottom:840},
  ];
  const atStop=postSlot(298,425,390,844,bounds);
  assert.equal(atStop.below,true);
  assert.equal(atStop.compact,false);
  assert.ok(atStop.top>=537);
  const compact=postSlot(298,425,390,844,[
    {left:0,right:390,top:0,bottom:412},
    {left:0,right:390,top:529,bottom:844},
  ]);
  assert.equal(compact.compact,true);
  assert.ok(compact.top+44+7<=529);
  assert.equal(compact.left+compact.tail,298);
});

test("청소년문화의집은 좁은 틈에서 장소 중복을 줄이고 44픽셀의 누를 영역을 유지한다",()=>{
  const bounds=[
    {left:154,right:225,top:469.96,bottom:497},
    {left:236,right:329,top:264,bottom:301},
    {left:286,right:354,top:538,bottom:565},
    {left:160,right:230,top:302,bottom:401},
    {left:12,right:378,top:66,bottom:231},
    {left:213,right:378,top:642,bottom:688},
  ];
  const card=postSlot(296.5,388.94,390,789,bounds);
  assert.equal(card.compact,true);
  assert.ok(card.top>=418 && card.top+44+7<=469.96);
  const name="꿈빛나래청소년문화의집";
  assert.equal(compactHeadline({name,title:"오산시, 2027년 "+name+" 청소년방과후아카데미(중등) 신입생 모집 안내"}),"청소년방과후아카데미(중등) 신입생 모집");
  assert.equal(compactHeadline({name,title:"임시 휴관 "+name+" 안내"}),"임시 휴관 "+name+" 안내");
});
