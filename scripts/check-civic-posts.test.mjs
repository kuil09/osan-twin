// Offline. Both production fetch paths are mocked; no public posts are copied.
import { test } from "node:test";
import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const src=new URL("../src/",import.meta.url);
registerHooks({
  resolve(specifier,context,next) {
    if (!context.parentURL?.startsWith(src.href) ||
        !(specifier.startsWith("@/") || specifier.startsWith("."))) return next(specifier,context);
    const url=specifier.startsWith("@/") ? new URL(specifier.slice(2),src) : new URL(specifier,context.parentURL);
    if (url.pathname.endsWith(".json")) return {url:url.href,shortCircuit:true,importAttributes:{type:"json"}};
    return next(url.href+".ts",context);
  },
});

const { parseCivicPosts, recentMayorPosts, recentCityPosts }=await import("../src/lib/live/civic-posts.ts");
const now=new Date("2027-01-01T00:01:00+09:00");
const mayor="yooa0618", city="osan_si";
const stamp="Fri, 01 Jan 2027 00:00:00 +0900";
const base=id=>"https://blog.naver.com/"+id;
const feed=(body,id=mayor)=>'<rss version="2.0"><channel><title><![CDATA['+
  (id===mayor?"오산시장 조용호":"오산시 블로그")+']]></title><link><![CDATA['+base(id)+
  '?fromRss=true&trackingCode=rss]]></link>'+body+'</channel></rss>';
function item({id=mayor,title="공원 안내",num="12345",guid=base(id)+"/"+num,
  url=guid+"?fromRss=true&trackingCode=rss",author=id,category=id===mayor?"조용호의\u00a0현장노트":"오산소식",
  desc="",tags="",date=stamp}={}) {
  return '<item><author>'+author+'</author><category><![CDATA['+category+']]></category><title><![CDATA['+
    title+']]></title><link><![CDATA['+url+']]></link><guid>'+guid+'</guid><description><![CDATA['+
    desc+']]></description><tag>'+tags+'</tag><pubDate>'+date+'</pubDate></item>';
}
const parse=body=>parseCivicPosts(feed(body),"오산시장",now);

test("KST 오늘 포함 30일, 자정·발행 시각·중복 및 민선9기 확인",()=>{
  const rows=parse(item({date:"Thu, 03 Dec 2026 00:00:00 +0900",num:"310"})+
    item({date:"Wed, 02 Dec 2026 23:59:59 +0900",num:"320"})+
    item({date:"Fri, 01 Jan 2027 00:01:01 +0900",num:"330"})+
    item({date:"Fri, 32 Dec 2026 00:00:00 +0900",num:"340"})+item()+item());
  assert.deepEqual(rows.map(p=>[p.url,p.date,p.time]),[
    [base(mayor)+"/12345","2027-01-01","00:00"],[base(mayor)+"/310","2026-12-03","00:00"]]);
  const june=item({date:"Tue, 30 Jun 2026 23:59:59 +0900"});
  assert.deepEqual(parseCivicPosts(feed(june),"오산시장",new Date("2026-07-01T00:00:01+09:00")),[]);
});

test("공식 채널명·작성자·글 번호와 원문 경로 검증, 본문 속 XML 무시",()=>{
  assert.throws(()=>parseCivicPosts(feed(item(),city),"오산시장",now));
  assert.throws(()=>parseCivicPosts(feed(item()).replace("오산시장 조용호","오산 시장"),"오산시장",now));
  for (const url of ["http://blog.naver.com/yooa0618/12","https://blog.naver.com.example.org/yooa0618/12",
    base(city)+"/321",base(mayor)+"/abc",base(mayor)+"/12345?next=x",base(mayor)+"/12345#test",
    base(mayor)+"/12345/../12",base(mayor)+"/0"]) assert.deepEqual(parse(item({url,guid:url})),[]);
  assert.deepEqual(parse(item({author:city})+item({url:base(mayor)+"/234"})),[]);
  assert.equal(parse(item({desc:"</item><item><author>조작</author>"})).length,1);
});

test("공지 본문·개인·후원·선거와 연락처 제외, 시설명만 최대 5건 전달",()=>{
  for (const title of ["선거 운동","후원 안내","개인 일정","연락 010-0000-0000","<script>"]) assert.deepEqual(parse(item({title})),[]);
  assert.deepEqual(parse(item({desc:"정치자금 안내"})+item({tags:"후원"})+item({category:"일상"})),[]);
  const [post]=parse(item({title:"오산시 청소년과 오산시 청년의 공원 산책",tags:"오산역,세마역",
    desc:"본문 비공개 고인돌공원에서 오산시립미술관으로. 오산역, 초평동, 오산시청, 오산대역"}));
  assert.deepEqual(post.mentions,["오산역","세마역"]);
  const tagged=parse(item({tags:"고인돌공원,오산시립미술관,오산역,세마역,독산성,오산대역"}))[0];
  assert.deepEqual(tagged.mentions,["고인돌공원","오산시립미술관","오산역","세마역","독산성과 세마대지"]);
  assert.equal(post.summary,"");
  assert.ok(!JSON.stringify(post).includes("본문 비공개"));
  assert.equal(parse(item({title:"오산시 청년과 오산시 청소년, 오산 역사 탐방"}))[0].mentions,undefined);
});

test("시장과 시청 RSS 각각 고정 요청, 불통·응답 오류를 정상 빈 목록과 구분",async t=>{
  const requested=[];
  t.mock.method(globalThis,"fetch",async(url,options)=>{
    requested.push(String(url));
    assert.ok(options.signal instanceof AbortSignal);
    assert.equal(options.redirect,"error");
    if (requested.length>2) return new Response("",{status:503});
    const id=requested.length===1 ? mayor : city;
    return new Response(feed(item({id,title:"독산성 안내 <시민기자단 견본>"}),id));
  });
  for (const [fn,role,source] of [[recentMayorPosts,"오산시장","조용호 시장 블로그"],[recentCityPosts,"오산시청","오산시 공식 블로그"]]) {
    const [post]=await fn(now);
    assert.equal(post.role,role); assert.equal(post.source,source);
    assert.equal(post.stage,"블로그 게시"); assert.equal(post.title,"독산성 안내");
    assert.deepEqual(post.mentions,["독산성과 세마대지"]);
  }
  assert.deepEqual(requested,[mayor,city].map(id=>"https://rss.blog.naver.com/"+id+".xml"));
  await assert.rejects(recentCityPosts(now));
  assert.deepEqual(parse(""),[]);
});

test("단순한 본문 언급과 주간 모음은 제외하고 경유지로 명시된 역은 연결한다",()=>{
  assert.equal(parse(item({title:"내년도 예산안 확정",desc:"대원2동 행정복지센터 신청사 토지보상비"}))[0].mentions,undefined);
  assert.equal(parse(item({title:"12월 셋째주 조용호의 현장노트",desc:"오산대역에서 마켓",tags:"오산대역"}))[0].mentions,undefined);
  assert.equal(parse(item({title:"공원 소개",desc:"오산시청에서 발행한 안내입니다."}))[0].mentions,undefined);
  const [route]=parse(item({title:"2027년 산업단지 출퇴근버스 운행",desc:"오산역에서 출발하는 1노선, 세마역에서 출발하는 2노선. 오산대역 인근은 미운행."}));
  assert.deepEqual(route.mentions,["오산역","세마역"]);
});

test("#156 의원 본인의 공개 글과 회의록을 구별하고 임기·수정·삭제를 반영한다",()=>{
  const id="chajiho5301";
  const ch=body=>feed(body,id).replace("오산시 블로그","경기도 오산시 국회의원 차지호");
  const text="지금 가장 시급한 과제는 기후적응입니다.";
  const parseMP=(params={},date=now)=>parseCivicPosts(ch(item({
    id,num:"224347738444",category:"국회 활동",title:"기후특위",date:"Wed, 15 Jul 2026 19:55:00 +0900",
    desc:text+" 외부 전송 금지 연락처",...params})),"국회의원",date);
  const posts=parseMP();
  assert.equal(posts.length,1);
  assert.equal(posts[0].quote,text);
  assert.match(posts[0].summary,/폭염/);
  assert.ok(!JSON.stringify(posts).includes("외부 전송 금지"));
  assert.equal(parseMP({desc:"수정"})[0].quote,undefined);
  for (const bad of [{author:"osan_si"},{category:"개인 글"},{desc:"당원 모임"},{desc:"후원 요청"}])
    assert.deepEqual(parseMP(bad),[]);
  assert.deepEqual(parseMP({},new Date("2028-06-01T00:00:00+09:00")),[]);
  assert.deepEqual(parseCivicPosts(ch(""),"국회의원",now),[]);
  assert.throws(()=>parseCivicPosts(ch(""),"오산시장",now));
});
