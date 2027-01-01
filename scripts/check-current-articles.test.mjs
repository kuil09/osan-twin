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
const {agendaFor,periodGroup}=await import("../src/lib/event-calendar.ts");
const {groupVenueNews}=await import("../src/lib/map/venue-news.ts");
const {eventDates,eventSessions,waitlistFor,validMilestones,onMilestone}=await import("../src/lib/life-timing.ts");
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

test("특별일은 선택한 하루의 최신 안내만 보여 주고 취소·기간 정정·자정 경과 시 닫는다",()=>{
  const now=time("2026-12-31T16:00:00");
  const source=find("family-idream-453");
  const original=eventDates(source,now);
  const entries=agendaFor([source],"2027-01-01",now).byDay;
  for(const point of source.highlights){
    const selected=entries.get(point.day)[0].item;
    assert.equal(selected.highlight_day,point.day);
    assert.equal(eventDates(currentArticle(selected,undefined,now),now),point.day.replaceAll("-",".")+" · "+point.label);
  }
  assert.equal(source.highlight_day,undefined);
  assert.equal(eventDates(source,now),original);
  const selected=entries.get("2027-01-01")[0].item;
  const revised={...source,highlights:[{day:"2027-01-01",label:"오전 휴관"},...source.highlights.slice(1)]};
  assert.equal(eventDates(currentArticle(selected,[revised],now),now),"2027.01.01 · 오전 휴관");
  assert.equal(currentArticle(selected,[{...source,highlights:source.highlights.slice(1)}],now),null);
  assert.equal(currentArticle(selected,[{...source,start:"2027-01-04"}],now),null);
  assert.equal(currentArticle(selected,[source],time("2027-01-02T00:00:00")),null);
  assert.equal(currentArticle(selected,undefined,time("2027-01-02T00:00:00")),null);
  const library=find("library-soriul-564394");
  const {byDay,periods}=agendaFor([library],"2027-01-02",now);
  const day=byDay.get("2027-01-02")[0].item;
  assert.equal(eventDates(currentArticle(day,[library],now),now),"2027.01.02 · 연장·연체 반납 가능");
  assert.equal(eventDates(periods[0],now),"2026.12.31 ~ 2027.01.03");
});

test("장시간 탭의 날짜 없는 공지는 게시 14일 뒤까지 유지하고 특별일은 기간에 맞게 남긴다",async()=>{
  const notice=find("parking-cheonghak-564396");
  const family=find("family-idream-453");
  for(const [day,active] of [["2027-01-07",true],["2027-01-08",false]]){
    const now=time(day+"T00:00:00");
    const server=await loadNeighborhood(day);
    assert.equal(server.events.some(item=>item.id===notice.id),active);
    assert.equal(!!currentArticle(notice,undefined,now),active);
    assert.equal(currentEvents([notice],now).length,Number(active));
    assert.ok(currentArticle(family,undefined,now));
  }
  assert.ok(currentArticle(family,undefined,time("2027-01-31T23:59:59")));
});

test("수업은 대기 접수 종료 시각부터 수업 기간을 앞에 두며 전시관 운영과 전시를 구분한다",()=>{
  const swim=events.find(item=>item.waitlist);
  const at=time("2027-01-06T20:00:00");
  const period="수업 2027.01.11 ~ 2027.02.05";
  assert.equal(eventDates(swim,new Date(+at-1)),"대기 신청 2027.01.06 06:00 ~ 20:00\n"+period);
  assert.equal(eventDates(swim,at),period+"\n대기 신청 마감됨 2027.01.06 20:00");
  assert.equal(periodGroup({category:"전시"}),"class");
  assert.equal(periodGroup({category:"전시관 운영"}),"service");
});

test("종강일 없는 3개월 과정을 장기 행사에 두되 종강일과 일별 수업은 만들지 않는다",async()=>{
  const course=find("ev-002");
  const {lastCourseMonth,exhibitionToday}=await import("../src/lib/life-timing.ts");
  assert.equal(course.end,null);
  assert.equal(lastCourseMonth(course),"2027-05");
  assert.equal(course.published_at,"2026-12-24");
  assert.equal(eventDates(course,morning),"2027.03.02 개강 · 3개월 과정");
  assert.equal(lastCourseMonth({...course,start:"2026-12-31"}),"2027-02");
  for(const patch of [{start:"2027-02-29"},{course_months:-3},{course_months:0},{course_months:2.5},{end:"2027-05-15"}]){
    assert.equal(lastCourseMonth({...course,...patch}),"");
  }
  for(const month of ["02","03","04","05","06"]){
    const day="2027-"+month+"-01";
    const now=time(day+"T08:00:00");
    const {periods,byDay}=agendaFor([course],day,now);
    assert.equal(periods.length,month>="03" && month<="05"?1:0);
    assert.deepEqual([...byDay.keys()],month<="03"?["2027-03-02"]:[]);
    assert.equal(currentEvents([course],now).length,month<="05"?1:0);
    const {events}=await loadNeighborhood(day);
    assert.equal(events.some(row=>row.id===course.id),month<="05");
  }
  assert.equal(exhibitionToday(find("art-5926"),time("2027-01-01T12:00:00")),"오늘 휴관");
  assert.equal(exhibitionToday(find("art-5926"),time("2027-02-07T12:00:00")),"오늘 휴관");
  assert.equal(exhibitionToday(find("art-5926"),time("2027-02-09T12:00:00")),"오늘 18:00까지 관람");
  assert.equal(exhibitionToday(find("art-5926"),morning),"오늘 휴관");
  assert.match(exhibitionToday(find("art-5443"),morning),/조명 22:00/);
  assert.equal(exhibitionToday(find("art-5443"),time("2027-01-18T10:00:00")),"");
});

test("#153 시립도서관 목록이 늦어도 열어 둔 소리울 공지를 유지하고 다른 시설과 섞지 않는다",()=>{
  const story=find("ev-007"), alert=find("library-soriul-564394");
  const name="오산시 소리울도서관";
  const branch={label:name,id:name,kind:"library",lat:story.lat,lon:story.lon};
  const marker={...branch,label:"다른 시설",kind:"life",id:"other"};
  const items=[story,alert,{...story,id:"other-story",place:marker.label}];
  const [markerId,early]=[...groupVenueNews(items,[],[],[])][0];
  const opened={...early,markerId};
  const groups=groupVenueNews(items,[marker,branch],[],[]);
  assert.equal(groups.size,2);
  assert.deepEqual(groups.get(branch.id).items,[story,alert]);
  assert.equal(currentVenue(opened,groups,true,morning).name,name);
  assert.deepEqual(currentVenue(opened,groupVenueNews(items.slice(2),[marker],[],[]),true,morning).items,[]);
});
