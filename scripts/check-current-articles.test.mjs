// node --experimental-strip-types --test scripts/check-current-articles.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const src=new URL("../src/",import.meta.url);
registerHooks({
  resolve(id,ctx,next){
    if(!ctx.parentURL?.startsWith(src.href) || !(id.startsWith("@/") || id.startsWith(".")))return next(id,ctx);
    const url=id.startsWith("@/")?new URL(id.slice(2),src):new URL(id,ctx.parentURL);
    return id.endsWith(".json")?{url:url.href,shortCircuit:true,importAttributes:{type:"json"}}:next(url.href+".ts",ctx);
  },
});
const {currentArticle,currentEvents,currentVenue}=await import("../src/lib/current-articles.ts");
const {loadNeighborhood}=await import("../src/lib/local-data.ts");
const {agendaFor}=await import("../src/lib/event-calendar.ts");
const {groupVenueNews}=await import("../src/lib/map/venue-news.ts");
const {eventSessions,waitlistFor,validMilestones,onMilestone}=await import("../src/lib/life-timing.ts");
const {events}=await loadNeighborhood("2026-12-31");
const time=stamp=>new Date(stamp+"+09:00");
const morning=time("2027-01-04T09:00:00");
const find=id=>events.find(row=>row.id===id);

test("조회 실패와 정상 응답에서 사라진 글을 구분하고, 접수 정정은 열어 둔 상세에도 적용한다",()=>{
  const saved=find("school-sucheong-e-1354317");
  assert.equal(currentArticle(saved,undefined,morning),saved);
  assert.equal(currentArticle(saved,[],morning),null);
  const corrected={...saved,title:"접수 마감",summary:"신청이 끝났습니다.",deadline:null};
  assert.equal(currentArticle(saved,[corrected],morning),corrected);
  assert.equal(saved.deadline,"2027-01-04");
  assert.equal(currentArticle(saved,undefined,time("2027-01-05T00:00:00")),null);
  const grant=find("ev-003");
  const at=time("2027-01-26T18:00:00");
  assert.ok(currentArticle(grant,undefined,new Date(+at-1)));
  assert.equal(currentArticle(grant,undefined,at),null);
  assert.equal(currentEvents([find("ev-010")],time("2027-01-30T16:00:00")).length,1);
});

test("수청초 상세에서 복귀할 때 같은 시설의 새 공지만 남기고, 마지막 공지가 끝나면 비운다",()=>{
  const original=find("school-sucheong-e-1354317");
  const marker={label:"수청초등학교",kind:"life",id:"school",lat:original.lat,lon:original.lon};
  const group=items=>groupVenueNews(items,[marker],[],[]);
  const saved={...group([original]).get(marker.id),markerId:marker.id};
  const changed={...original,title:"새 소식",id:"another-id"};
  assert.deepEqual(currentVenue(saved,group([changed]),true,morning).items,[changed]);
  assert.deepEqual(currentVenue(saved,group([]),true,morning).items,[]);
  assert.deepEqual(currentVenue(saved,group([]),false,morning).items,[original]);
  assert.deepEqual(currentVenue(saved,group([]),false,time("2027-01-05T00:00:00")).items,[]);
  assert.deepEqual(saved.items,[original]);
});

test("상세의 토요일·일요일 회차를 섞지 않고 선택일 삭제나 자정 경과 시 다른 날로 옮기지 않는다",()=>{
  const show=find("ev-009");
  const day="2027-01-16";
  const entry=agendaFor([show],day,morning).byDay.get(day)[0].item;
  const fresh={...show,title:"공연 정정",sessions:show.sessions.slice(1)};
  const current=currentArticle(entry,[fresh],morning);
  assert.equal(current.title,fresh.title);
  assert.deepEqual(eventSessions(current).map(s=>s.time),["14:00","16:30"]);
  assert.equal(currentArticle(entry,[{...show,sessions:show.sessions.slice(3)}],morning),null);
  assert.equal(currentArticle(entry,[show],time("2027-01-17T00:00:00")),null);
});

test("수영 대기 신청을 본접수로 바꾸지 않고 대기 시각 정정과 취소를 따른다",()=>{
  const term=events.find(e=>e.waitlist);
  const waiting=waitlistFor(term);
  const corrected={...term,waitlist:{...term.waitlist,closes:"2027-01-06T18:00:00+09:00"}};
  const latest=currentArticle(waiting,[corrected],morning);
  assert.ok(latest.waiting);
  assert.equal(latest.deadline_at,corrected.waitlist.closes);
  assert.equal(currentArticle(waiting,[{...term,waitlist:undefined}],morning),null);
  assert.equal(currentArticle(term,[corrected],morning).deadline,"2027-01-05");
});

test("같은 원문의 예매 시작·개학일은 선택한 날짜를 유지하고, 지나간 휴관일은 다시 보이지 않는다",async()=>{
  const source=find("family-idream-453");
  const point=validMilestones(source).find(m=>m.day==="2027-01-27");
  const selected=onMilestone(source,point);
  const latest=await loadNeighborhood("2027-01-26");
  const now=time("2027-01-26T10:00:00");
  assert.equal(currentArticle(selected,latest.events,now).event_at,point.at);
  assert.equal(currentArticle(selected,[{...source,milestones:[]}],now),null);
  assert.deepEqual(currentEvents([source],now)[0].highlights.map(p=>p.day),["2027-01-29","2027-01-30","2027-01-31"]);
  assert.deepEqual(currentEvents([source],time("2027-02-01T00:00:00")),[]);
  const vacation=find("letter-kseong-e-1354395");
  const school=onMilestone(vacation,validMilestones(vacation)[0]);
  const march=time("2027-03-01T00:00:00");
  const returned=currentEvents([vacation],march);
  assert.equal(returned[0].start,"2027-03-02");
  assert.equal(currentArticle(school,returned,march).event_at,school.event_at);
});
