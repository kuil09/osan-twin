// node --experimental-strip-types --test scripts/check-notice-closures.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const src=new URL("../src/",import.meta.url);
const stub=code=>({url:"data:text/javascript,"+encodeURIComponent(code),shortCircuit:true});
registerHooks({
  resolve(id,ctx,next){
    if(!ctx.parentURL?.startsWith(src.href))return next(id,ctx);
    if(id==="next/cache")return stub("export const unstable_cache=f=>f");
    if(id==="@/lib/db")return stub("export const sql=()=>{throw Error('unexpected SQL')}");
    if(!(id.startsWith("@/") || id.startsWith(".")))return next(id,ctx);
    const url=id.startsWith("@/")?new URL(id.slice(2),src):new URL(id,ctx.parentURL);
    return id.endsWith(".json")?{url:url.href,shortCircuit:true,importAttributes:{type:"json"}}:next(url.href+".ts",ctx);
  },
});
const {collectNotices}=await import("../src/lib/live/local-refresh.ts");
const {boardsFor,listNotices}=await import("../src/lib/live/notice-feed.ts");
const {loadNeighborhood}=await import("../src/lib/local-data.ts");
const {agendaFor,periodGroup}=await import("../src/lib/event-calendar.ts");
const {isApplication}=await import("../src/lib/life-timing.ts");

const now=new Date("2026-12-31T10:00:00+09:00");
const today="2026-12-31";
const title="겨울방학 체험교실 모집";
const closed="[접수 종료] "+title;
const library=boardsFor(0)[0];
const row=(name=title,id=911111,date="2026.12.30")=>
  `<tr><td><a onclick="fnDetail('${id}')">${name}</a></td><td>${date}</td></tr>`;
const detail='<h2>'+title+'</h2><section class="conArea">신청기간: 2026.12.31 09:00 ~ 2027.1.4. 18:00<br>행사일시: 2027.1.6.</section>';

// No network, database or production cache. Advance the shared board cursor
// independently from the Seoul date to exercise every list on the same input.
async function cycle(previous,turn,board,html,body) {
  const urls=[];
  const state=await collectNotices({seen:{},items:[],sources:{},...previous,turn:turn-1},now,async url=>{
    urls.push(url);
    if(url===board.list && html!==undefined)return html;
    if(body && url.endsWith("postIdx=911111"))return body;
    throw Error("offline");
  });
  assert.ok(urls.length<=4);
  if(!body)assert.equal(urls.length,3);
  return state;
}

test("8개 동 모두 명시적 종료만 수집하고 목록 누락·장애로 모집 공지를 지우지 않는다",async()=>{
  const districts=new Set();
  for(let turn=0;turn<5;turn++)for(const board of boardsFor(turn).filter(b=>b.kind==="dong")){
    districts.add(board.key);
    const menu=new URL(board.list).searchParams.get("mId");
    const post=(name,id=901010)=>`<tr><td><a onclick="goTo.view('','${id}','111','${menu}')">${name}</a></td><td>2026.12.30</td></tr>`;
    const previous=await cycle(null,turn,board,post(title));
    assert.equal(previous.items.length,1);
    for(const missing of [undefined,"",post("기관 주소 안내",901011)]){
      const stale=await cycle(previous,turn+5,board,missing);
      assert.deepEqual(stale.items,previous.items);
    }
    const next=await cycle(previous,turn+5,board,post(closed));
    assert.equal(next.sources[board.key].status,"ok");
    assert.deepEqual(next.items,[]);
    assert.equal(next.expired[previous.items[0].id],"2026-12-30");
    assert.deepEqual((await cycle(next,turn+10,board,post(title))).items,[]);
  }
  assert.equal(districts.size,8);
});

test("접수 종료는 같은 도서관 글의 신청 시각만 내리고 확인한 행사일은 보존한다",async()=>{
  const previous=await cycle(null,0,library,row(),detail);
  assert.equal(previous.items[0].deadline_at,"2027-01-04T18:00:00+09:00");
  for(const status of [closed,title+" (모집완료)","［신청 종료］ "+title]){
    const next=await cycle(previous,2,library,row(status));
    const [event]=next.items;
    assert.equal(event.id,previous.items[0].id);
    assert.match(event.title,/접수 마감/);
    for(const key of ["deadline","deadline_at","apply_from","apply_at"])assert.equal(event[key],undefined);
    const feed=(await loadNeighborhood(today,next.items)).events.filter(i=>i.id===event.id);
    assert.equal(feed.length,1);
    assert.ok(!isApplication(feed[0],now));
    const agenda=agendaFor(feed,"2027-01-01",now);
    assert.deepEqual(agenda.days,["2027-01-06"]);
    assert.equal(agenda.byDay.get("2027-01-06")[0].action,false);
    assert.deepEqual((await cycle(next,4,library,row())).items,next.items);
  }
});

test("기관·글 번호·게시일·제목이 다른 행이나 모호한 상태로는 종료를 판단하지 않는다",async()=>{
  const previous=await cycle(null,0,library,row(),detail);
  for(const html of [
    row(closed,911112),row(closed,911111,"2026.12.29"),row(closed,911111,"2027.01.01"),
    row(closed,911111,"2026.02.30"),row(closed+" 특별반"),row(closed)+row(),
  ]){
    const next=await cycle(previous,2,library,html);
    assert.deepEqual(next.items,previous.items);
    assert.deepEqual(next.expired,{});
  }
  const other={...previous.items[0],url:"https://www.osan.go.kr/csc/bbs/view.do?bIdx=911111"};
  assert.deepEqual((await cycle({items:[other]},2,library,row(closed))).items,[other]);
  for(const marker of ["접수 연장","접수 취소","신청 완료","접수 종료일 변경","접수 마감 임박","모집 완료 후 추가 모집","접수 종료 취소"]){
    const closures=[];
    listNotices(library,row("["+marker+"] "+title),now.toISOString(),today,closures);
    assert.deepEqual(closures,[],marker);
  }
});

test("고정 자료의 도서관 원문은 자동 목록의 종료 표시로 변경하지 않는다",async()=>{
  const source=(await loadNeighborhood(today)).events.find(i=>i.id==="ev-005");
  const next=await cycle(null,0,library,row("[모집 완료] "+source.title,568181));
  assert.deepEqual(next.expired,{});
  assert.deepEqual((await loadNeighborhood(today,next.items)).events.filter(i=>i.id===source.id),[source]);
});

test("문화재단 프로그램은 제목에 공연이 없어도 공지로 읽고 공연일·예매일은 추측하지 않는다",()=>{
  const arts=Array.from({length:5},(_,turn)=>boardsFor(turn)).flat().find(b=>b.kind==="arts");
  const names=["신년 클래식 음악회","뮤지컬 겨울 이야기","오산 신년콘서트","청소년 오케스트라 정기연주회"];
  const html=[...names,"콘서트 입찰 안내","연주회 참가자 명단"].map((title,n)=>
    '<tr><td><a href="/arts/program/view.do?mId=0101010000&amp;idx='+(89120+n)+'">'+title+'</a></td><td>2026.12.30</td></tr>').join("");
  const list=listNotices(arts,html,today,today);
  assert.deepEqual(list.map(s=>s.title),names);
  const agenda=agendaFor(list,"2027-01-01",now);
  assert.equal(agenda.notices.length,4);
  assert.deepEqual(agenda.days,[]);
  assert.deepEqual(listNotices(library,names.map((name,n)=>row(name,971234+n)).join(""),today,today),[]);
});


const jan=new Date("2027-01-01T12:00:00+09:00");
const course="새해 도서관 겨울방학 독서 강좌 수강생 모집";
const courseBody="<h2>"+course+'</h2><section class="conArea">신청기간: 2027.1.1 ~ 2027.1.10<br>교육기간: 2027.1.11 ~ 2027.2.20</section>';
async function collectCourse(name,old=[],at=jan) {
  const calls=[];
  const state=await collectNotices({turn:3,items:old,sources:{},seen:{}},at,async url=>{
    calls.push(url);
    if(url===library.list)return row(name,911111,"2027.01.01");
    if(url.endsWith("postIdx=911111"))return courseBody.replace(course,name);
    throw Error("offline");
  });
  assert.equal(calls.length,name===course&&!old.length ? 4 : 3);
  return state.items;
}
async function shown(items){
  const feed=await loadNeighborhood("2027-01-01",items);
  return feed.events.filter(e=>e.id==="notice-library-911111");
}

test("자동 강좌와 저장된 기관 공지는 강좌 탭에서 수업과 신청 기간을 구별한다",async()=>{
  const [fresh]=await collectCourse(course);
  assert.equal(fresh.category,"강좌");
  const saved={...fresh,category:"기관 공지"};
  const [event]=await shown([saved]);
  assert.equal(saved.category,"기관 공지");
  assert.equal(periodGroup(event),"class");
  assert.equal(isApplication(event,jan),true);
  assert.deepEqual(agendaFor([event],"2027-01-01",jan).days,["2027-01-01","2027-01-10"]);
  for(const [title,category,group] of [
    ["신년 강좌 만족도 설문","기관 공지","service"],
    ["강좌 강사 모집","기관 공지","service"],
    ["도서관 강좌실 대관 운영","기관 공지","service"],
    [course,"가정통신문","school"],
  ])assert.equal(periodGroup((await shown([{...saved,title,category}]))[0]),group);
});

test("명시적 마감은 신청만 제거하고, 행사 취소는 수업 일정까지 내린다. 저장분도 같다",async()=>{
  const [fresh]=await collectCourse(course);
  for(const label of ["[접수 마감]","(신청마감)","［모집 마감］","[행사 취소]","[강좌취소]"]){
    const name=label+" "+course;
    const cancelled=label.includes("취소");
    const saved={...fresh,category:"기관 공지",title:name};
    const updated=await collectCourse(name,[fresh]);
    assert.deepEqual(await collectCourse(course,[saved]),updated);
    assert.deepEqual(await collectCourse(course,updated),updated);
    for(const items of [[saved],updated,await collectCourse(name)]) {
      const events=await shown(items);
      const agenda=agendaFor(events,"2027-01-01",jan);
      assert.deepEqual(agenda.days,[]);
      assert.deepEqual(agenda.applications,[]);
      if(!items.length)continue;
      const [event]=events;
      assert.equal(isApplication(event,jan),false);
      assert.equal(event.deadline,null);
      assert.equal(event.apply_from,undefined);
      if(cancelled){
        assert.match(event.title,/취소/);
        assert.equal(event.start,null);
        assert.equal(event.end,null);
        assert.deepEqual(agenda.periods,[]);
        assert.equal(agenda.notices.length,1);
      }else{
        assert.equal(event.start,"2027-01-11");
        assert.equal(event.end,"2027-02-20");
        assert.equal(agenda.periods.length,1);
        assert.equal(periodGroup(event),"class");
        assert.equal((await collectCourse("[행사 취소] "+course,items))[0].start,undefined);
      }
    }
  }
});

test("14일 넘은 게시물은 새로 수집하지 않되 같은 글의 기간 중 취소는 반영한다",async()=>{
  const [fresh]=await collectCourse(course);
  const later=new Date("2027-01-19T10:00:00+09:00");
  assert.deepEqual(await collectCourse("[행사 취소] "+course,[fresh],later),[]);
  const [closed]=await collectCourse(course+" (접수 마감)",[fresh],later);
  assert.equal(closed.deadline,undefined);
  assert.equal(closed.end,"2027-02-20");
});

test("마감일 안내·일부 마감·취소 방법·재모집을 전체 종료로 오인하지 않는다",()=>{
  for(const name of [
    "[접수 마감일] "+course, "[접수 마감 임박] "+course, "[일부 모집 마감] "+course,
    "[행사 취소 안내] "+course, "[행사 취소] 정정 "+course, "[접수 마감] "+course+" 추가 모집",
    "[강좌] 겨울방학 [신청 마감] 특별반 모집",course+" (신청 취소 방법)",
  ]) {
    const closed=[];
    listNotices(library,row(name),now.toISOString(),today,closed);
    assert.deepEqual(closed,[],name);
  }
});
