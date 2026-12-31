// node --experimental-strip-types --test scripts/check-notice-feed.test.mjs
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import assert from "node:assert/strict";

const src = new URL("../src/",import.meta.url);
const stub = code => ({url:"data:text/javascript,"+encodeURIComponent(code),shortCircuit:true});
registerHooks({
  resolve(id,c,next){
    if (!c.parentURL?.startsWith(src.href))return next(id,c);
    if(id==="next/cache")return stub("export const unstable_cache=f=>f;");
    if(id==="next/server")return stub("export const NextResponse=Response;export const after=fn=>globalThis.jobs.push(fn)");
    if(id==="@/lib/db")return stub("export function sql(...args){return globalThis.fakeNoticeSql(...args)}");
    if(!(id.startsWith("@/") || id.startsWith(".")))return next(id,c);
    const u=id.startsWith("@/")?new URL(id.slice(2),src):new URL(id,c.parentURL);
    return id.endsWith(".json")?{url:u.href,shortCircuit:true,importAttributes:{type:"json"}}:next(u.href+".ts",c);
  },
});
const {boardsFor,listNotices,noticeKey,readFields}=await import("../src/lib/live/notice-feed.ts");
const {collectNotices,kickLocalRefresh,prepareLocalNotices,refreshedNotices}=await import("../src/lib/live/local-refresh.ts");
const {loadNeighborhood}=await import("../src/lib/local-data.ts");
const {GET}=await import("../src/app/api/life/route.ts");
const now=new Date("2026-12-31T12:00:00+09:00");
const board=boardsFor(0)[0];
const title="도서관 겨울방학 공연 신청";
const row=(id,date="2026.12.31",name=title)=>`<tr><td><a href="#" onclick="fnDetail('${id}')">${name}</a></td><td>${date}</td></tr>`;
const detail=body=>`<h2>${title}</h2><section class="conArea">${body}</section>`;
const listing=row(568181)+row(909090);
const article=detail("신청기간: 2027.1.1. ~ 2027.1.4.(월) 18:00<br>행사일시: 2027-01-06<br>장소: 중앙도서관");
const today="2026-12-31";

test("공식 게시판 식별자로 합치고 개인정보·잘못된 날짜와 연결을 제외한다",()=>{
  assert.equal(noticeKey("https://www.osanlibrary.go.kr/jungang/bbs/20001/bbsPostDetail.do?postIdx=568181"),noticeKey("https://www.osanlibrary.go.kr/intro/menu/10050/bbs/20001/bbsPostDetail.do?postIdx=568181"));
  for(const html of ["<a>도서관 상단 메뉴 안내</a>",row("https://external.example"),row(4,"2026.02.30")])
    assert.throws(()=>listNotices(board,html,now.toISOString(),today));
  const entries=listNotices(board,row(2,"2026.12.29","교육 지원 안내 010-0000-0000")+row(3,"2027.01.01")+row(5),now.toISOString(),today);
  assert.equal(entries.length,1);
  const raw=readFields(entries[0],detail("신청기간: 2026.12.31 ~ 1.3<br>행사일시: 2027.02.29<br>장소: 도서관"),[]);
  assert.equal(raw.start,undefined);
  assert.equal(raw.deadline,undefined);
  assert.equal(raw.lat,undefined);
  const noEnd=readFields(entries[0],detail("<p><strong>2. 접수기간:</strong> 2027. 1. 4.(월) 10:00부터 ~ 선착순</p>"),[]);
  assert.equal(noEnd.apply_from,"2027-01-04");
  assert.equal(noEnd.deadline,undefined);
  const cutoff=readFields(entries[0],detail("접수 마감일시: 2027. 1. 4.(월) 14:00"),[]);
  assert.equal(cutoff.apply_from,undefined);
  assert.equal(cutoff.deadline_at,"2027-01-04T14:00:00+09:00");
  for(const body of ["접수일시: 2027.1.4.", "접수마감: 1.4.", "신청기간: 2027.1.1 ~ 2027.1.6<br>접수 마감일: 2027.1.5"]) {
    assert.equal(readFields(entries[0],detail(body),[]).deadline,undefined);
  }
});

test("6시간 회차의 4회 예산, 원문 실측 날짜·공간, 장애시 보존과 만료",async()=>{
  const calls=[];
  const state=await collectNotices(undefined,now,async url=>{
    calls.push(url);
    if(url===board.list)return listing;
    if(url.includes("postIdx=909090"))return article;
    throw Error("offline");
  });
  assert.equal(calls.length,4);
  assert.equal(state.items.length,1);
  const [post]=state.items;
  assert.equal(post.published_at,today);
  assert.equal(post.start,"2027-01-06");
  assert.equal(post.apply_from,"2027-01-01");
  assert.equal(post.deadline_at,"2027-01-04T18:00:00+09:00");
  assert.equal(post.place,"오산시 중앙도서관");
  assert.ok(post.lat && post.lon);
  assert.equal(state.seen["ev-005"],now.toISOString());
  const failed=await collectNotices({...state,turn:state.turn+1},new Date(+now+43200000),async()=>{throw Error("unavailable")});
  assert.deepEqual(failed.items,state.items);
  assert.equal(failed.sources.library.last_success_at,now.toISOString());
  assert.ok(failed.sources.library.last_failure_at);
  assert.ok((await loadNeighborhood(today,failed.items)).events.some(e=>e.id===post.id));
  assert.ok(!(await loadNeighborhood("2027-01-07",failed.items)).events.some(e=>e.id===post.id));
});

test("학교 공개 목록에서 작성자와 첨부를 제외하고 원문 링크만 만든다",()=>{
  const [item]=listNotices(boardsFor(3)[0],'<tr><td><a data-id="1353113" class="nttInfoBtn">겨울방학 중 돌봄교실 운영 안내</a></td><td>작성자 예시</td><td>등록일 2026.12.24</td></tr>',now.toISOString(),today);
  assert.match(item.url,/selectNttInfo\.do\?mi=6381&bbsId=3178&nttSn=1353113$/);
  assert.doesNotMatch(JSON.stringify(item),/작성자/);
});

test("홈 응답은 원격 호출을 기다리지 않고 동시 갱신은 한 회차로 묶인다",async t=>{
  t.mock.timers.enable({apis:["Date"],now:+now});
  const calls=[];
  globalThis.jobs=[];
  const env=process.env.DATABASE_URL;delete process.env.DATABASE_URL;
  t.after(()=>{delete globalThis.jobs;if(env!==undefined)process.env.DATABASE_URL=env;});
  t.mock.method(globalThis,"fetch",async url=>{
    calls.push(url);
    return new Response(url===board.list?listing:article);
  });
  const first=await GET();await GET();
  assert.equal(calls.length,0);
  assert.ok((await first.json()).events.some(e=>e.id==="letter-unam-e-1353113"));
  await Promise.all(globalThis.jobs.map(run=>run()));
  assert.equal(calls.length,4);
  const second=await (await GET()).json();
  assert.equal(second.events.filter(e=>e.id==="notice-library-909090").length,1);
  assert.equal(second.events.find(e=>e.id==="ev-005").checked_at,today);
  await globalThis.jobs.at(-1)();
  assert.equal(calls.length,4);
});

test("공유 회차 83272 다음부터 기관 10곳을 5회에 한 번씩, 도서관과 학교를 별도로 순환한다",()=>{
  const batch=Array.from({length:20},(_,i)=>boardsFor(83273+i));
  assert.deepEqual(batch[0].map(b=>b.key),["woonam-m","dong-1","dong-2"]);
  assert.deepEqual(batch.slice(1,5).map(b=>b[0].key),["library","unam-e","library","woonam-m"]);
  for(const three of batch)assert.equal(new Set(three.map(b=>b.list)).size,3);
  for(let i=0;i<=15;i++){
    const keys=batch.slice(i,i+5).flatMap(a=>a.slice(1).map(b=>b.key));
    assert.deepEqual(keys.sort(),["arts","child-center","dong-0","dong-1","dong-2","dong-3","dong-4","dong-5","dong-6","dong-7"]);
  }
});

test("목록 재등장은 원문 검토일을 바꾸지 않고 수동 원문과 시설 일정을 중복 수집하지 않는다",async()=>{
  const calls=[];
  const fetchList=async url=>{
    calls.push(url);
    if(url===board.list)return row(564394)+listing+row(909090);
    if(url.includes("postIdx=909090"))return article;
    throw Error("offline");
  };
  const state=await collectNotices(undefined,now,fetchList);
  assert.equal(calls.length,4);
  assert.equal(state.seen["library-soriul-564394"],now.toISOString());
  assert.equal(state.items.length,1);
  const old=listNotices(board,row(564394),now.toISOString(),today)[0];
  const next=await collectNotices({...state,turn:state.turn+1,items:[old,...state.items]},new Date(+now+43200000),fetchList);
  assert.equal(calls.length,7);
  assert.deepEqual(next.items,state.items);
  assert.notEqual(next.seen["ev-005"],state.seen["ev-005"]);
  const school=boardsFor(3)[0];
  const html=[1352837,1352493].map(id=>'<tr><td><a class="nttInfoBtn" data-id="'+id+'">겨울방학 교실 운영 안내</a></td><td>2026.12.23</td></tr>').join("");
  const s=await collectNotices({...state,turn:2},now,async url=>{
    if(url===school.list)return html;
    throw Error("offline");
  });
  assert.equal(s.seen["ev-014"],now.toISOString());
  assert.equal(s.seen["letter-unam-e-1352493"],now.toISOString());
  assert.deepEqual(s.items,state.items);
});

test("이미 마감된 글은 다음 목록 조회에서 제목만으로 되살아나지 않는다",async()=>{
  const html=row(911,"2026.12.25");
  const first=await collectNotices(undefined,now,async url=>{
    if(url===board.list)return html;
    if(url.includes("postIdx=911"))return detail("접수기간: 2026.12.25 ~ 2026.12.30");
    throw Error("offline");
  });
  assert.equal(first.items.length,0);
  let calls=0;
  const second=await collectNotices({...first,turn:first.turn+1},new Date(+now+43200000),async url=>{
    calls++;
    if(url===board.list)return html;
    throw Error("offline");
  });
  assert.equal(calls,3);
  assert.equal(second.items.length,0);
  const later=await collectNotices(second,new Date("2027-01-10T02:00:00Z"),async()=>{throw Error("offline")});
  assert.deepEqual(later.expired,{});
});

test("제목에 숨긴 개인정보와 결과 발표, 모순되는 날짜와 시간은 반영하지 않는다",()=>{
  const titles=["학생 지원 선정 결과 안내","학기 교육 김○○ 대상자","교육 신청 ０１０－１２３４－５６７８","학교 운영 &#64; 안내","돌봄교실 추첨 결과"];
  const items=listNotices(board,titles.map((t,i)=>row(i,today,t)).join("")+row(15).repeat(10)+row(16),now.toISOString(),today);
  assert.deepEqual(items.map(i=>i.id),["notice-library-15","notice-library-16"]);
  for(const invalid of ["2027.1.4.(금) ~ 2027.1.5.", "2027.1.4. 19:00 ~ 2027.1.4. 10:00","2027.1.4.부터 선착순 취소","2027.1.4. ~ 1.6.","2027.02.29 ~ 2027.03.01"]){
    const result=readFields(items[0],detail("신청기간: "+invalid),[]);
    assert.equal(result.apply_from,undefined,invalid);
    assert.equal(result.deadline,undefined,invalid);
  }
  assert.throws(()=>readFields(items[0],'<section class="conArea">행사일시: 2027-01-06</section><p>'+title+'</p>',[]));
});

test("공유 DB 실행권을 얻은 회차만 수집하고 다음 방문은 저장된 자료를 사용한다",async t=>{
  t.mock.timers.enable({apis:["Date"],now:+now});
  const env=process.env.DATABASE_URL;
  process.env.DATABASE_URL="test-only";
  const reset=()=>{
    delete globalThis.osanNextNoticeCheck;
    delete globalThis.osanNoticeState;
  };
  reset();
  t.after(()=>{
    reset();
    delete globalThis.fakeNoticeSql;
    if(env===undefined)delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL=env;
  });
  const calls=[];
  const leases=[];
  let saved={turn:83272,refreshed_at:new Date(+now-21600000).toISOString(),items:[],seen:{},sources:{}};
  globalThis.fakeNoticeSql=async (query,args)=>{
    if(query.startsWith("select payload"))return [{payload:JSON.stringify(saved)}];
    if(query.includes("boards-lease")){
      leases.push(query);
      return leases.length===2?[{id:"boards-lease"}]:[];
    }
    saved=JSON.parse(args[1]);
    return [];
  };
  t.mock.method(globalThis,"fetch",async url=>{
    calls.push(url);
    return new Response("unavailable",{status:503});
  });
  await kickLocalRefresh();
  assert.deepEqual(calls,[]);
  assert.match(leases[0],/interval '6 hours'/);
  t.mock.timers.tick(60000);
  await Promise.all([kickLocalRefresh(),kickLocalRefresh()]);
  assert.equal(saved.turn,83273);
  assert.deepEqual(calls,boardsFor(83273).map(b=>b.list));
  reset();
  await kickLocalRefresh();
  assert.equal(leases.length,2);
  assert.equal(calls.length,3);
});

test("육아종합지원센터의 센터 공지와 보육·교육 뉴스는 원문 번호가 같아도 합치지 않는다",async()=>{
  const child=boardsFor(1).find(b=>b.kind==="child");
  const sources=JSON.parse(readFileSync(new URL("../data/sources.json",import.meta.url),"utf8")).items;
  const neis=sources.find(s=>s.id==="src-007");
  assert.ok(neis.needs_api_key && !neis.auto_refreshable);
  assert.equal(sources.find(s=>s.id==="src-006").url, child.list);
  assert.equal(child.list,"https://www.osanchild.or.kr/board/list.asp?BoardID=0001");
  const html=query=>'<tr><td class="alignLeft"><a href="view.asp?'+query+'" class="subject">2027년 어린이안전교육 연간일정 안내</a></td><td>2026.12.21</td></tr>';
  const official=html("sn=12005&page=1&search=&SearchString=&BoardID=0001&Cate=");
  const wrong=["sn=12005&BoardID=0008","sn=12005&BoardID=0001&boardid=0008","sn=12005&BoardID=00012","sn=12005&BoardID=0001&sn=111","sn=12005&search=BoardID=0001"];
  for(const query of wrong)assert.throws(()=>listNotices(child,html(query),now.toISOString(),today));
  const [item]=listNotices(child,official,now.toISOString(),today);
  assert.equal(item.url,"https://www.osanchild.or.kr/board/view.asp?BoardID=0001&sn=12005");
  assert.equal(item.published_at,"2026-12-21");
  assert.equal(item.start,undefined);
  assert.equal(item.deadline,undefined);
  const old={...item,id:"notice-child-12005",url:"https://www.osanchild.or.kr/board/view.asp?sn=12005&BoardID=0008"};
  assert.equal(noticeKey(old.url),"");
  assert.equal(noticeKey(item.url),noticeKey("https://www.osanchild.or.kr/board/view.asp?sn=12005&page=1&BoardID=0001"));
  const calls=[];
  const state=await collectNotices({turn:0,sources:{child:{status:"ok",titles:1}},items:[old]},now,async url=>{
    calls.push(url);
    if(url===child.list)return official;
    throw Error("offline");
  });
  assert.equal(calls.length,3);
  assert.deepEqual(state.items,[item]);
  assert.equal(state.sources.child,undefined);
  assert.equal(state.sources["child-center"].titles,1);
});

const {GET:calendar}=await import("../src/app/api/calendar/route.ts");
const {POST:nearby}=await import("../src/app/api/nearby/route.ts");

function coldWorker(t,read) {
  t.mock.timers.enable({apis:["Date","setTimeout"],now:+now});
  const env=process.env.DATABASE_URL;
  process.env.DATABASE_URL="test-only";
  const reset=()=>{
    delete globalThis.osanNextNoticeCheck;
    delete globalThis.osanNoticeState;
    delete globalThis.osanNoticeRead;
  };
  reset();
  globalThis.jobs=[];
  const queries=[];
  globalThis.fakeNoticeSql=async (query,args)=>{
    queries.push([query,args]);
    if(query.includes("boards-lease"))return [];
    return [{payload:JSON.stringify(await read())}];
  };
  const fetch=t.mock.method(globalThis,"fetch",async()=>{throw Error("unexpected fetch");});
  t.after(()=>{
    reset();
    delete globalThis.jobs;
    delete globalThis.fakeNoticeSql;
    if(env===undefined)delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL=env;
    assert.equal(fetch.mock.callCount(),0);
  });
  return queries;
}

const hr=3600_000;
const fixture=age=>({
  refreshed_at:new Date(+now-age).toISOString(),sources:{},seen:{},
  items:listNotices(board,row(909090),now.toISOString(),today),
});
const runAfter=()=>Promise.all(globalThis.jobs.splice(0).map(run=>run()));
const found=events=>events.some(item=>item.id==="notice-library-909090");

test("첫 달력·집 주변·생활 요청은 저장 공지를 함께 읽고 기존 6시간 만료를 연장하지 않는다",async t=>{
  const saved=fixture(5*hr);
  const queries=coldWorker(t,()=>saved);
  // Public junction, never passed to the shared SQL read.
  const point=()=>new Request("https://example.invalid/api/nearby",{
    method:"POST",body:new URLSearchParams({lat:"37.14331667",lon:"127.07816389"}),
  });
  const responses=await Promise.all([calendar(),nearby(point()),GET()]);
  assert.equal(responses[1].headers.get("cache-control"),"no-store");
  for(const response of responses){
    const json=await response.json();
    assert.ok(found(json.local_events??json.events));
  }
  await runAfter();
  t.mock.timers.tick(hr-1);
  await prepareLocalNotices();
  await kickLocalRefresh();
  assert.deepEqual(queries,[["select payload from local_refresh where id = $1",["sources"]]]);
  t.mock.timers.tick(1);
  await prepareLocalNotices();
  assert.equal(queries.length,1); // Warm stale response does not wait for SQL.
  await kickLocalRefresh();
  assert.equal(queries.length,3);
  assert.match(queries[2][0],/boards-lease/);
});

test("느린 DB는 첫 250ms만 함께 대기하고 정적 응답 뒤 같은 읽기를 이어받는다",async t=>{
  const pending=Promise.withResolvers();
  const queries=coldWorker(t,()=>pending.promise);
  let ready=0;
  const first=prepareLocalNotices().then(()=>ready++);
  t.mock.timers.tick(249);
  const second=prepareLocalNotices().then(()=>ready++);
  await Promise.resolve();
  assert.equal(ready,0);
  t.mock.timers.tick(1);
  await Promise.all([first,second]);
  assert.equal(ready,2);
  const fallback=await (await calendar()).json();
  assert.ok(fallback.local_events.length>0 && !found(fallback.local_events));
  const after=runAfter();
  pending.resolve(fixture(hr));
  await after;
  assert.ok(found((await (await calendar()).json()).local_events));
  await runAfter();
  assert.equal(queries.length,1);
});

test("DB 장애 시 정적 응답과 5분 재시도 제한, 복구 시 24시간 미만 자료만 허용한다",async t=>{
  let saved;
  const queries=coldWorker(t,()=>{
    if(!saved)throw Error("offline");
    return saved;
  });
  const fallback=await (await GET()).json();
  assert.ok(fallback.events.length>0 && !found(fallback.events));
  await runAfter();
  saved=fixture(24*hr-300001);
  t.mock.timers.tick(299999);
  await prepareLocalNotices();
  await kickLocalRefresh();
  assert.equal(queries.length,1);
  t.mock.timers.tick(1);
  await prepareLocalNotices();
  assert.ok(found(refreshedNotices()));
  assert.equal(queries.length,2);
  await kickLocalRefresh();
  assert.match(queries[2][0],/boards-lease/);
  t.mock.timers.tick(1);
  assert.deepEqual(refreshedNotices(),[]);
  t.mock.timers.tick(60000);
  await prepareLocalNotices();
  assert.deepEqual(refreshedNotices(),[]);
  await kickLocalRefresh();
  assert.equal(queries.length,5);
});
