// node --experimental-strip-types --test scripts/check-civic-feed.test.mjs
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { combine, duringTerm, filterActivities, reviewed } from "../src/lib/civic-feed.ts";
import {atomHeader, readFeedXml} from "../src/lib/live/feed-xml.ts";
import rows from "../src/lib/civic.json" with {type:"json"};

function civicSource() {
  return ["lib/live/mp-videos.ts","lib/live/publisher-cache.ts","app/api/civic-feed/route.ts"]
    .map(file=>readFileSync(new URL("../src/"+file,import.meta.url),"utf8")).join("\n");
}

registerHooks({
  resolve(id, ctx, next) {
    if (["./CivicPeople","./CivicFacebook","./useMediaDialog"].includes(id))
      return next(new URL("../src/components/"+id.slice(2)+(id==="./useMediaDialog"?".ts":".tsx"),import.meta.url).href,ctx);
    if (id.endsWith(".css")) return {url:"data:text/javascript,export default null",shortCircuit:true};
    if (id.endsWith(".json")) {
      const path=id.startsWith("@/") ? new URL("../src/"+id.slice(2),import.meta.url).href : id;
      return {...next(path,ctx),importAttributes:{type:"json"}};
    }
    if (id.startsWith("@/")) return next(new URL("../src/"+id.slice(2)+".ts",import.meta.url).href,ctx);
    return next(id,ctx);
  },
  load(url, ctx, next) {
    if (!url.endsWith(".tsx")) return next(url,ctx);
    const source = ts.transpileModule(readFileSync(new URL(url),"utf8"), {
      compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext, jsx: ts.JsxEmit.ReactJSX },
    }).outputText;
    return {format:"module", source, shortCircuit:true};
  },
});
const {DAY_MS,seoulDay}=await import("../src/lib/service-day.ts");
const { CivicPeople }=await import("../src/components/CivicPeople.tsx");
const { CivicActivities, CivicFeed }=await import("../src/components/CivicFeed.tsx");

test("공식 활동과 개인 채널을 구분하고 회의일을 게시일로 표기하지 않는다",()=>{
  const html=renderToStaticMarkup(createElement(CivicActivities,{feed:{items:rows,checkedAt:reviewed}}));
  assert.match(html,/2026-12-21 회의/);
  assert.match(html,/2026-12-21 15:02 게시/);
  assert.match(html,/12월 8~9일 국회/);
  assert.match(html,/저장본/);
  assert.match(html,/국회도서관/);
  assert.match(html,/의원별 홈페이지/);
  assert.match(html,/인물별 SNS/);
  assert.equal(rows.length,combine([],reviewed,rows).length);
  for (const item of rows) {
    assert.ok(item.meeting ? item.url.includes("/viewer/minutes/") :
      item.url.includes("/watch?v=")||item.url.includes("/pressBBSview.do?uid="));
    assert.ok(item.stage);
  }
});

test("동일 안건은 양쪽 주체로 조회되며 새 보도 8건이 들어와도 회의록을 유지",()=>{
  const shared=rows.find(r=>r.also);
  const updates=Array.from({length:8},(_,i)=>({...shared,url:"https://example.org/"+i,also:undefined,relatedUrl:undefined}));
  const all=combine([...updates,{...updates[0],url:shared.relatedUrl}],reviewed,rows);
  assert.equal(all.length,rows.length+8);
  for (const role of ["시의회","오산시장"]) assert.ok(filterActivities(all,role,"예산","").includes(shared));
  assert.equal(filterActivities(all,"전체","예산","남촌동").length,1);
  assert.equal(filterActivities(all,"오산시장","교통","남촌동").length,0);
  assert.equal(filterActivities(all,"전체","","금암동").length,1);
});

test("임기 경계와 미래 자료를 걸러낸다",()=>{
  assert.equal(duringTerm("오산시장","2026-06-30"),false);
  assert.equal(duringTerm("국회의원","2028-05-30"),false);
  const data=combine([{...rows[0],date:"2027-01-02",url:"future"}],reviewed,rows);
  assert.ok(!data.some(r=>r.url==="future"));
  assert.equal(combine([],"2030-07-01",rows).length,0);
});

test("공개 원본 이외의 출처와 광고를 제외하고 자동 조회 실패 시 저장본으로 표시", async t => {
  const source = civicSource();
  const script = ts.transpileModule(source, {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ESNext },
  }).outputText;
  const {runInNewContext} = await import("node:vm");
  const channel = "UC4MYU9cTj7bbmw78J29VtuA";
  const entry = (id, title, owner=channel) => `<entry><yt:channelId>${owner}</yt:channelId><yt:videoId>${id}</yt:videoId><title>${title}</title><published>2026-12-31T15:22:00Z</published><media:description>숨긴 설명문</media:description></entry>`;
  const xml = `<feed><name>미남 차지호</name><uri>https://www.youtube.com/channel/${channel}</uri>` +
    entry("12345678901","오산시 교통 현안") + entry("12345678902","오산시 후원") +
    entry("12345678903","오산시 광고","other") + "</feed>";
  const news = (domain, date="2027-01-01")=>({
    published_at_kst:date, title:"시의회 소식",sources:[{publisher:"오산시의회 언론보도",
      url:"https://"+domain+"/council/kr/pressBBSview.do?page=1&uid="+"b".repeat(32)}],
  });
  t.mock.method(Date,"now",()=>Date.parse("2027-01-01T02:00:00+09:00"));
  let connected=true;
  const get=runInNewContext(script.replace(/^import .*$/gm,"").replace(/^export /gm,"")+"\nGET", {
    atomHeader, readFeedXml, DAY_MS, seoulDay, AbortSignal, URL, Response, Date, combine, duringTerm, civic:rows, cached:(_key,_time,loader)=>loader(),
    mpBlogFeed:async()=>[],
    mayorFeed:async()=>{if(!connected) throw Error("offline");return [{role:"오산시장",title:"버스 소식",date:"2026-12-31",time:"16:30",source:"시장 블로그",stage:"블로그 게시",url:"https://blog.naver.com/yooa0618/111",mentions:["오산역"]}]},
    cachedAt:()=>undefined,peekCache:()=>null,
    getSnapshotEvents:async()=>({
      generated_at_kst:"2026-12-31T12:00:00+09:00",
      events:[news("www.osancouncil.go.kr","2026-12-30"),news("example.com","2026-12-31"),
        news("www.osancouncil.go.kr","2021-01-01"),{...news("www.osancouncil.go.kr"),title:"저장일 이후 글"}],
    }),
    fetch:async url=>{
      assert.equal(url,"https://www.youtube.com/feeds/videos.xml?channel_id="+channel);
      return new Response(connected?xml:xml.replace("미남 차지호","다른 채널"));
    },
  });
  const data=await (await get()).json();
  assert.equal(data.items.length,rows.length+3);
  assert.equal(data.mayorRefreshed,true);
  assert.equal(data.councilRefreshed,false);
  assert.equal(data.councilAsOf,"2026-12-31");
  assert.ok(data.items.some(item=>item.title==="시의회 소식" && item.source.includes("2026-12-31 저장본")));
  assert.ok(!data.items.some(item=>item.title==="저장일 이후 글"));
  assert.ok(filterActivities(data.items,"오산시장","교통","").some(row=>row.title==="버스 소식" && !("mentions" in row)));
  assert.equal(data.items[0].time,"00:22");
  assert.equal(data.items[0].date,"2027-01-01");
  assert.doesNotMatch(JSON.stringify(data),/example\.com|후원|광고|숨긴 설명문|page=1/);
  connected=false;
  const fallback=await (await get()).json();
  assert.equal(fallback.refreshed,false);
  assert.equal(fallback.councilRefreshed,false);
  assert.equal(fallback.mayorRefreshed,false);
  assert.equal(fallback.items.length,rows.length+1);
});

test("외부 응답 전에도 최신순 활동과 주체 필터, 인물 채널이 노출되고 조회 시각은 만들지 않는다",()=>{
  const html=renderToStaticMarkup(createElement(CivicFeed));
  assert.match(html,/<h2>오산시장·국회의원·시의회 활동<\/h2>/);
  assert.match(html,/활동 주체.*인물별 SNS.*예산 비교.*최신순.*<article/s);
  assert.ok(html.indexOf("<article") < html.indexOf("<details"));
  assert.doesNotMatch(html,/한국시간 조회|오산시의회 유튜브/);
  assert.match(html,/저장본/);
  const cards=html.split("<article").slice(1);
  const dates=cards.map(card=>card.match(/\d{4}-\d{2}-\d{2}/)[0]);
  assert.deepEqual(dates,[...dates].sort().reverse());
  for(const card of cards)assert.match(card,/<a [^>]*class="civic-original"[^>]*><strong>[^<]+.* ↗.*?<\/a>/);
});

test("시장의 도로 사업은 금암동 교통과 예산 양쪽으로 찾을 수 있고 주체가 다른 영상은 섞이지 않는다",()=>{
  const roads=filterActivities(rows,"오산시장","교통","금암동");
  assert.equal(roads.length,1);
  assert.match(roads[0].title,/도로 사업/);
  assert.deepEqual(roads,filterActivities(rows,"오산시장","예산","금암동"));
  assert.deepEqual(filterActivities(rows,"국회의원","교통","금암동"),[]);
});

test("전체 10명, 시의원 8명, 시장과 국회의원 각각의 외부 채널을 임기 안에만 표시한다",()=>{
  const view=(role,today="2027-01-01")=>renderToStaticMarkup(createElement(CivicPeople,{role,today}));
  const all=view("전체");
  const council=view("시의회");
  assert.equal(all.match(/<option/g)?.length,11);
  assert.equal(council.match(/<option/g)?.length,9);
  assert.match(council,/오산시의회 유튜브/);
  assert.match(council,/조미선 시의원/);
  assert.doesNotMatch(council,/차지호|조용호/);
  assert.match(view("오산시장"),/조용호 오산시장 공식 소개.*blog.naver.com\/yooa0618/);
  assert.match(view("국회의원"),/차지호 국회의원 유튜브/);
  assert.doesNotMatch(view("전체","2028-05-30"),/차지호/);
  assert.equal(view("국회의원","2028-05-30"),"");
  assert.equal(view("전체","2030-07-01"),"");
});

test("시장 블로그 게시물과 시의회 공식 회의록은 서로 구분되는 원문 링크로 표시한다",()=>{
  const personal={role:"오산시장",title:"공개 게시물",url:"https://blog.naver.com/yooa0618/1234",date:"2026-12-31",
    source:"시장 블로그",stage:"게시",summary:""};
  const html=renderToStaticMarkup(createElement(CivicActivities,{feed:{items:[personal,...rows],mayorRefreshed:true,checkedAt:reviewed}}));
  assert.match(html,/조용호 오산시장.*블로그 원문 ↗/);
  assert.match(html,/차지호 국회의원.*유튜브 원문 ↗/);
  assert.match(html,/시장 블로그 최신 목록/);
  assert.match(html,/오산시의회 제308회 본회의 임시회의록/);
  assert.match(html,/href="https:\/\/blog.naver.com\/yooa0618\/1234"/);
});

test("#138 시의회는 저장 기록만 사용하고 연결이 끊긴 공식 채널만 다시 읽는다",async t=>{
  const {runInNewContext}=await import("node:vm");
  const {cached,cachedAt,peekCache}=await import("../src/lib/live/cache.ts");
  const source=civicSource();
  const script=ts.transpileModule(source,{
    compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ESNext},
  }).outputText;
  let now=Date.parse("2027-01-01T02:00:00+09:00"),attempts=0,videos=0,blog=0;
  t.mock.method(Date,"now",()=>now);
  const channel="UC4MYU9cTj7bbmw78J29VtuA";
  const xml="<feed><name>미남 차지호</name><uri>https://www.youtube.com/channel/"+channel+
    "</uri><entry><yt:channelId>"+channel+"</yt:channelId><yt:videoId>12345678901</yt:videoId><title>오산시 교통 소식</title><published>2026-12-31T15:12:00Z</published></entry></feed>";
  const get=runInNewContext(script.replace(/^import .*$/gm,"").replace(/^export /gm,"")+"\nGET",{
    atomHeader,readFeedXml,DAY_MS,seoulDay,AbortSignal,URL,Response,Date,combine,duringTerm,civic:rows,cached,cachedAt,peekCache,
    mpBlogFeed:()=>cached("civic:blog:mp",1800_000,async()=>{if(++attempts===1)throw Error("offline");return []}),
    mayorFeed:()=>cached("civic:blog:mayor",1800_000,async()=>{blog++;return []}),
    getSnapshotEvents:async()=>null,
    fetch:async url=>{assert.equal(url,"https://www.youtube.com/feeds/videos.xml?channel_id="+channel);videos++;return new Response(xml)},
  });
  const first=await get(), partial=await first.json();
  assert.equal(partial.partial,true);
  assert.ok(partial.items.some(i=>i.title==="오산시 교통 소식"));
  assert.ok(partial.items.some(i=>i.role==="시의회"));
  assert.match(first.headers.get("Cache-Control"),/s-maxage=60, must-revalidate$/);
  now+=59_999;
  await get();assert.deepEqual([attempts,videos,blog],[1,1,1]);
  now++;
  const [next,other]=await Promise.all([get(),get()]);
  assert.equal((await next.json()).partial,false);
  const loaded=await other.json();
  assert.equal(loaded.councilRefreshed,false);
  assert.ok(loaded.items.some(i=>i.role==="시의회"));
  // Recovering the blog must not reset the age of the other feeds.
  assert.match(next.headers.get("Cache-Control"),/s-maxage=1740, must-revalidate$/);
  now+=1_739_000;
  assert.match((await get()).headers.get("Cache-Control"),/max-age=1, s-maxage=1, must-revalidate$/);
  assert.deepEqual([attempts,videos,blog],[2,1,1]);
});

test("#156 직접 인용·글은 본인 계정에만 표시하고 모양이 비슷한 주소와 타인의 글은 뺀다",()=>{
  const blog={role:"오산시장",url:"https://blog.naver.com/yooa0618/134",date:"2026-12-31",title:"새해의 시정",
    summary:"시정 목표에 대한 요약",quote:"인용한 한 문장",stage:"블로그 게시"};
  const feed={items:[blog,...rows,...[blog.url+"?param=1",blog.url.replace("com","com.example.org"),
    blog.url.replace("yooa0618","osan_si")].map(url=>({...blog,title:"타 계정",url}))]};
  const html=renderToStaticMarkup(createElement(CivicPeople,{role:"오산시장",today:"2027-01-01",feed}));
  assert.match(html,/새해의 시정.*<blockquote.*인용한 한 문장.*시정 목표에 대한 요약/);
  assert.match(html,/조용호 페이스북 글과 사진을 여기서 보기/);
  assert.doesNotMatch(html,/타 계정|차지호|<iframe|plugins\/page/);
  const filtered=renderToStaticMarkup(createElement(CivicPeople,{role:"오산시장",today:"2027-01-01",feed,preferList:true},"기존 주제"));
  assert.match(filtered,/기존 주제/);
  assert.doesNotMatch(filtered,/새해의 시정/);
});

test("#156 의원 여덟 명의 의안과 회의록은 검증한 개인 경로에 연결한다",async()=>{
  const {councilRecords}=await import("../src/lib/civic-records.ts");
  const people=JSON.parse(readFileSync(new URL("../src/lib/live/civic-council.json",import.meta.url),"utf8"));
  const bills=new Set();
  for (const member of people) {
    const [statement,bill]=councilRecords(member.name,member.profile,"2027-01-01");
    assert.equal(new URL(statement.url).searchParams.get("mem_sch"),member.profile.split("/").at(-2));
    assert.match(statement.kind,/시의회 발언/);
    assert.match(bill.kind,/발의/);
    assert.equal(new URL(bill.url).hostname,"www.osancouncil.go.kr");
    assert.deepEqual(councilRecords(member.name,member.profile,"2026-07-01"),[]);
    bills.add(bill.url);
  }
  assert.equal(bills.size,8);
  assert.deepEqual(councilRecords("조용호",people[0].profile,"2027-01-01"),[]);
});

test("#160 인물별 SNS와 전체 목록에서 본인 게시물의 채널·원문·작성자를 일관되게 표시한다",async()=>{
  const {publication}=await import("../src/lib/civic-publication.ts");
  const blog={role:"국회의원",date:"2026-12-29",url:"https://blog.naver.com/chajiho5301/123",title:"공개 글"};
  const video=rows.find(row=>row.source==="차지호 의원 공식 유튜브");
  assert.equal(publication(video).channel,"유튜브");
  assert.equal(publication(blog).channel,"블로그");
  assert.equal(publication(blog).owner.name,publication(video).owner.name);
  for(const invalid of [
    {...blog,role:"시의회"},{...blog,role:"오산시장"},{...blog,date:"2024-05-29"},
    {...blog,meeting:true},{...video,source:"다른 채널"},{...video,url:video.url+"&other=1"},
  ]) assert.equal(publication(invalid),undefined);
  const feed={items:[video,{...video,title:"다른 계정",source:"다른 채널"}],mpBlog:[blog]};
  const html=renderToStaticMarkup(createElement(CivicPeople,{role:"국회의원",today:"2027-01-01",feed}));
  assert.equal(html.match(/>원문 ↗/g)?.length,2);
  assert.match(html,/인물별 SNS.*차지호 국회의원.*개인 SNS.*공식 소개.*페이스북 글·사진.*여기서 보기.*인스타그램 ↗.*유튜브 ↗.*블로그 ↗.*개인 게시물/);
  assert.doesNotMatch(html,/다른 계정|의정 기록|<iframe/);
});

test("#187 페이스북 진입점은 한 곳에 두고 사용자가 열기 전에는 플러그인을 만들지 않는다",async()=>{
  const { CivicFacebook }=await import("../src/components/CivicFacebook.tsx");
  const members=["civic-council","civic-leaders"].flatMap(file=>
    JSON.parse(readFileSync(new URL("../src/lib/live/"+file+".json",import.meta.url),"utf8")));
  for(const p of members){
    const [fb,...others]=p.channels.filter(c=>c.label==="페이스북");
    assert.ok(fb && !others.length);
    assert.match(fb.timelineCheckedAt,/^\d{4}-\d{2}-\d{2}$/);
    assert.equal(fb.timeline,["조용호","차지호","조미선","김상미"].includes(p.name));
    const html=renderToStaticMarkup(createElement(CivicFacebook,{name:p.name,url:fb.url,timeline:!!fb.timeline}));
    assert.equal(html.match(/페이스북 글·사진/g)?.length,1);
    assert.match(html,/aria-describedby="civic-meta-notice".*개인정보 안내/);
    assert.doesNotMatch(html,/<iframe|plugins\/page|preconnect|dns-prefetch/);
    if(fb.timeline){
      assert.match(html,/aria-haspopup="dialog".*여기서 보기.*Meta에 연결/);
      assert.ok(!html.includes(fb.url));
    }else{
      assert.ok(html.includes('href="'+fb.url+'" target="_blank" rel="noopener noreferrer"'));
      assert.match(html,/페이스북에서 열기 ↗.*글 미리보기를 지원하지 않아요/);
      assert.doesNotMatch(html,/<button/);
    }
  }
  for(const url of ["https://www.facebook.com.example.org/person","https://www.facebook.com/person/posts/123"]){
    assert.equal(renderToStaticMarkup(createElement(CivicFacebook,{name:"인물",url,timeline:false})),"");
  }
});
