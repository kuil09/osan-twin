// node --experimental-strip-types --test scripts/check-notice-feed.test.mjs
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
    if(id==="@/lib/db")return stub("export function sql(){throw Error('unexpected SQL')}");
    if(!(id.startsWith("@/") || id.startsWith(".")))return next(id,c);
    const u=id.startsWith("@/")?new URL(id.slice(2),src):new URL(id,c.parentURL);
    return id.endsWith(".json")?{url:u.href,shortCircuit:true,importAttributes:{type:"json"}}:next(u.href+".ts",c);
  },
});
const {boardsFor,listNotices,noticeKey,readFields}=await import("../src/lib/live/notice-feed.ts");
const {collectNotices}=await import("../src/lib/live/local-refresh.ts");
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
  const failed=await collectNotices(state,new Date(+now+21600000),async()=>{throw Error("unavailable")});
  assert.deepEqual(failed.items,state.items);
  assert.equal(failed.sources.library.last_success_at,now.toISOString());
  assert.ok(failed.sources.library.last_failure_at);
  assert.ok((await loadNeighborhood(today,failed.items)).events.some(e=>e.id===post.id));
  assert.ok(!(await loadNeighborhood("2027-01-07",failed.items)).events.some(e=>e.id===post.id));
});

test("학교 공개 목록에서 작성자와 첨부를 제외하고 원문 링크만 만든다",()=>{
  const [item]=listNotices(boardsFor(0)[1],'<tr><td><a data-id="1353113" class="nttInfoBtn">겨울방학 중 돌봄교실 운영 안내</a></td><td>작성자 예시</td><td>등록일 2026.12.24</td></tr>',now.toISOString(),today);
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
  await globalThis.jobs.at(-1)();
  assert.equal(calls.length,4);
});
