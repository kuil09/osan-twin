// Offline. Exercise the real release parsers, HTTP destinations and shared caches.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

const src = new URL("../src/", import.meta.url);
registerHooks({
  resolve(id, context, next) {
    if (id === "next/server") return next("next/server.js", context);
    if (!context.parentURL?.startsWith(src.href) || !(id.startsWith("@/") || id.startsWith("."))) {
      return next(id, context);
    }
    const url = id.startsWith("@/") ? new URL(id.slice(2), src) : new URL(id, context.parentURL);
    if (url.pathname.endsWith(".mjs")) return next(url.href,context);
    if (url.pathname.endsWith(".json")) return { url: url.href, shortCircuit: true, importAttributes: { type: "json" } };
    return next(url.href + ".ts", context);
  },
});
const {checkPublishers}=await import("../src/lib/live/publisher-check.ts");
const {readFeedXml,atomHeader}=await import("../src/lib/live/feed-xml.ts");
const {GET:events}=await import("../src/app/api/events/route.ts");
const {GET:posts}=await import("../src/app/api/local-posts/route.ts");
const {GET:civic}=await import("../src/app/api/civic-feed/route.ts");
const {GET:videos}=await import("../src/app/api/place-videos/route.ts");
const {channels}=await import("../src/lib/live/youtube.ts");
const {channel}=await import("../src/lib/live/mp-videos.ts");
const {freshnessView}=await import("../src/lib/live/freshness-view.ts");
const read=(get,query="")=>get(new Request("https://app.invalid/api/read"+query));
const day="2027-01-02", start=Date.parse(day+"T05:45:00+09:00");
const names={osan_si:"오산시 블로그",yooa0618:"오산시장 조용호",chajiho5301:"경기도 오산시 국회의원 차지호"};
function rss(id) {
  return `<rss version="2.0"><channel><title>${names[id]}</title><link>https://blog.naver.com/${id}</link>
    <description>never-persist-raw</description></channel></rss>`;
}
function atom(id) {
  const name=id===channel?"미남 차지호":Object.values(channels).find(c=>c.id===id).name;
  const uri=`<uri>https://www.youtube.com/channel/${id}</uri>`;
  return `<feed xmlns="http://www.w3.org/2005/Atom"><author><name>${name}</name>${uri}</author>
    <entry><id>yt:video:ABCDEF12345</id><yt:videoId>ABCDEF12345</yt:videoId><yt:channelId>${id}</yt:channelId>
    <title>오산시 소식</title><published>2027-01-01T06:00:00Z</published>${uri}</entry></feed>`;
}

test("공식 7개 목록은 원본을 공유하고 저장 지표에서 글·URL·비공개 오류를 제거한다",async t=>{
  t.mock.timers.enable({apis:["Date"],now:start});
  const calls=[];
  let failing=false;
  t.mock.method(globalThis,"fetch",async (url,init)=>{
    const u=new URL(url);
    calls.push(url);
    assert.equal(init.redirect,"error");
    assert.equal(init.cache,"no-store");
    if(u.hostname==="rss.blog.naver.com"){
      const id=u.pathname.slice(1,-4);
      if(failing && id==="yooa0618") throw new DOMException("never-persist-timeout","TimeoutError");
      if(failing && id==="osan_si") return new Response(rss(id).replace("</channel>","<item></channel>"));
      return new Response(rss(id));
    }
    assert.equal(u.origin+u.pathname,"https://www.youtube.com/feeds/videos.xml");
    const id=u.searchParams.get("channel_id");
    const content=atom(id);
    return new Response(failing && id===channel ? content.slice(0,content.indexOf("<title>")) : content);
  });
  for (const get of [events,civic,posts,videos]) assert.equal((await read(get,"?forced=1")).status,400);
  assert.equal(calls.length,0);
  const [first,a,b,c]=await Promise.all([checkPublishers(day),read(events),read(civic),read(posts)]);
  assert.equal(Object.keys(first).length,7);
  assert.equal(calls.length,7);
  assert.equal(new Set(calls).size,7);
  assert.ok(Object.values(first).every(v=>v.status==="ok"));
  assert.equal(first["city-blog"].count,0);
  assert.equal(first["city-video"].count,1);
  assert.equal(first["mp-video"].count,1);
  for(const response of [a,b,c]){
    assert.equal((await response.json()).validUntil,start+1800_000);
    assert.match(response.headers.get("Cache-Control"),/s-maxage=1800/);
  }
  t.mock.timers.tick(1798_900);
  for(const get of [events,civic,posts]) {
    const response=await read(get);
    assert.match(response.headers.get("Cache-Control"),/max-age=1, s-maxage=1/);
    assert.equal((await response.json()).validUntil,start+1800_000);
  }
  assert.equal(calls.length,7);
  failing=true;
  t.mock.timers.tick(1100);
  const [next,response,nearby]=await Promise.all([checkPublishers(day,first),read(civic),read(posts)]);
  assert.equal(calls.length,14);
  assert.equal(next["city-blog"].status,"error");
  assert.equal(next["mayor-blog"].status,"timeout");
  assert.equal(next["mp-video"].status,"error");
  assert.equal(next["mp-video"].successAt,start);
  assert.equal(next["mp-video"].count,undefined);
  const data=await response.json();
  assert.equal(data.partial,true);
  assert.equal(data.refreshed,false);
  assert.ok(!data.items.some(row=>row.url.endsWith("ABCDEF12345")));
  assert.match(response.headers.get("Cache-Control"),/s-maxage=60/);
  assert.equal((await nearby.json()).partial,true);
  assert.doesNotMatch(JSON.stringify([first,next]),/never-persist|https?:|ABCDEF12345|오산|chajiho/);
});

test("잘린 Atom, 중첩 항목, 과대 응답과 선언된 외부 엔터티를 거부한다",async()=>{
  for(const data of [atom(channel).slice(0,-7),atom(channel).replace("</entry>",""),
    atom(channel).replace("<entry>","<entry><entry></entry>"),"<!DOCTYPE x>"+atom(channel)])
    assert.throws(()=>atomHeader(data));
  await assert.rejects(readFeedXml(new Response("a".repeat(2*1024*1024+1))));
  await assert.rejects(readFeedXml(new Response("ok",{headers:{"content-length":3000000}})));
});

test("원본별 집계는 운영 보고서 32개 한도 안에서 구버전과 새 점검표를 구분한다",()=>{
  const rows=[{id:"daily-data-check-v1",metrics:{day,publishers:{
    "other":"never-export","city-video":{status:"ok",count:0,attemptedAt:start,successAt:start},
    "mp-video":{status:"error",count:9,attemptedAt:start,reason:"never-export"}}}}];
  const report=freshnessView(start,rows,null,{});
  assert.ok(report.items.length<=32);
  assert.equal(report.items.filter(row=>row.id.startsWith("feed-")).length,7);
  assert.equal(report.items.find(row=>row.id==="feed-mp-video").count,undefined);
  assert.doesNotMatch(JSON.stringify(report),/never-export/);
});
