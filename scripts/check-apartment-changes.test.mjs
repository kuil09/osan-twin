// node --experimental-strip-types --test scripts/check-apartment-changes.test.mjs
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";
import apartmentData from "../data/apt_profiles.json" with {type:"json"};

const src = new URL("../src/",import.meta.url);
registerHooks({
  resolve(id,ctx,next) {
    if (!ctx.parentURL?.startsWith(src.href) || !(id.startsWith("@/") || id.startsWith("."))) return next(id,ctx);
    const url = id.startsWith("@/") ? new URL(id.slice(2),src) : new URL(id,ctx.parentURL);
    return id.endsWith(".json") ? {url:url.href,shortCircuit:true,importAttributes:{type:"json"}} : next(url.href+".ts",ctx);
  },
});
const {loadNeighborhood} = await import("../src/lib/local-data.ts");
const {isApplication} = await import("../src/lib/life-timing.ts");
const {homeDistrict} = await import("../src/lib/home-candidate.ts");
const {changes,events} = await loadNeighborhood("2026-12-31");
const bids = changes.filter(row=>row.bid_closes_at);

test("업체 입찰은 주민 신청·의견·공사 일정과 별개로 제공하며 관리업체 선정 결과를 추정하지 않는다", () => {
  assert.equal(bids.length,2);
  const [lift,fire] = bids.toSorted((a,b)=>a.bid_closes_at.localeCompare(b.bid_closes_at));
  assert.equal(lift.published_at,"2026-12-22");
  assert.equal(lift.bid_closes_at,"2027-01-04T17:00:00+09:00");
  assert.match(lift.summary,/20대.*입찰.*선정할 예정[\s\S]*운행을 멈추는 날짜는 공고에 없습니다/);
  assert.equal(fire.published_at,"2026-12-29");
  assert.equal(fire.bid_closes_at,"2027-01-11T17:00:00+09:00");
  assert.match(fire.summary,/3월.*9월.*예정[\s\S]*세대별 방문 일정/);
  for (const item of bids) {
    assert.match(item.url,/^https:\/\/www\.k-apt\.go\.kr\/bid\/bidDetail\.do\?bidNum=\d+$/);
    assert.equal(isApplication(item,new Date("2026-12-31T12:00+09:00")),false);
    assert.deepEqual([item.start,item.end,item.deadline,item.comment_how],[null,null,null,null]);
    assert.ok(!events.some(row=>row.url===item.url));
  }
});

test("입찰 공고는 게시일부터 한국시각 17시 직전까지 제공하고 마감 시각부터 숨긴다",async t=>{
  t.mock.timers.enable({apis:["Date"],now:Date.parse("2026-12-31T09:00:00+09:00")});
  for(const row of bids) {
    const visible = async date=>(await loadNeighborhood(date)).changes.some(item=>item.id===row.id);
    assert.equal(await visible("2026-12-21"),false);
    assert.equal(await visible(row.published_at),true);
    const close = Date.parse(row.bid_closes_at);
    t.mock.timers.setTime(close-1);
    assert.equal(await visible(),true);
    t.mock.timers.setTime(close);
    assert.equal(await visible(),false);
    assert.equal(await visible("2027-02-01"),false);
  }
});

test("공동주택 3건의 단지명·주소·좌표·행정동을 단지 자료 및 행정 경계와 대조한다", () => {
  const apartments = [...bids,changes.find(c=>c.id==="chg-eum-649947")];
  for (const item of apartments) {
    const site = apartmentData.complexes.find(site=>site.name===item.place);
    assert.equal(site.coord_source,"exact_road_match");
    assert.equal(item.address,"경기도 오산시 "+site.address);
    assert.deepEqual([item.lat,item.lon],[site.lat,site.lon]);
    assert.equal(item.dong,homeDistrict(item.lon,item.lat));
    assert.equal(item.dong,site.haengjeong_dong);
  }
});

test("원동주공 정비구역 면적과 오산역 연결도로 준공 예정일 변경을 시 고시로 구분한다", async () => {
  const won = changes.find(c=>c.id==="chg-eum-649947");
  assert.equal(won.published_at,"2026-12-17");
  assert.match(won.summary,/16,095㎡.*15,303㎡.*792㎡/);
  assert.match(won.contact,/031-8036-7774/);
  const road = changes.find(c=>c.id==="chg-eum-647331");
  assert.equal(road.published_at,"2026-12-18");
  assert.match(road.summary,/2026년 12월 31일.*2028년 7월 31일/);
  assert.match(road.contact,/031-8036-7869/);
  for (const item of [road,won]) {
    assert.ok(item.url.startsWith("https://www.eum.go.kr/web/gs/gv/gvGosiDet.jsp?seq="));
    assert.equal(item.deadline,null);
    assert.equal(item.bid_closes_at,undefined);
  }
  assert.ok((await loadNeighborhood("2028-07-31")).changes.some(c=>c.id===road.id));
  assert.ok(!(await loadNeighborhood("2028-08-01")).changes.some(c=>c.id===road.id));
});

test("창을 열어둬도 입찰 시각부터 목록과 배지에서 빼고 신청·의견으로 표시하지 않는다",async()=>{
  const {eventDates,changeIsCurrent,referenceLabel}=await import("../src/lib/life-timing.ts");
  for(const item of bids) {
    const at=new Date(item.bid_closes_at);
    const before=new Date(at.getTime()-1);
    assert.equal(changeIsCurrent(item,before),true);
    assert.equal(changeIsCurrent(item,at),false);
    assert.equal(eventDates(item,before),"업체 입찰 마감 "+item.bid_closes_at.slice(0,10).replaceAll("-",".")+" 17:00");
    assert.match(eventDates(item,at),/^업체 입찰 종료/);
    assert.equal(referenceLabel(item.url),"공동주택 입찰 공고");
  }
  const road=changes.find(c=>c.id==="chg-eum-647331");
  assert.equal(changeIsCurrent(road,new Date("2028-07-31T14:59:59Z")),true);
  assert.equal(changeIsCurrent(road,new Date("2028-07-31T15:00:00Z")),false);
});
