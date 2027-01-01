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
    if (url.pathname.endsWith(".json")) return { url: url.href, shortCircuit: true, importAttributes: { type: "json" } };
    return next(url.href + ".ts", context);
  },
});
const { getCitizenEvents, getSnapshotEvents } = await import("../src/lib/live/events.ts");
const { channels, channelUploads } = await import("../src/lib/live/youtube.ts");
const { cityFeed } = await import("../src/lib/live/civic-posts.ts");
const blog = "https://rss.blog.naver.com/osan_si.xml";
const atom = "https://www.youtube.com/feeds/videos.xml?channel_id=";

function sample(channel) {
  if (!channel) return `<rss version="2.0"><channel><title>오산시 블로그</title><link>https://blog.naver.com/osan_si</link>
    <item><author>osan_si</author><category>오산소식</category><title>세마동 버스 노선</title>
      <link>https://blog.naver.com/osan_si/12345</link><guid>https://blog.naver.com/osan_si/12345</guid>
      <pubDate>Fri, 01 Jan 2027 01:00:00 +0900</pubDate><description>본문 제외</description></item>
    </channel></rss>`;
  const uri = `<uri>https://www.youtube.com/channel/${channel.id}</uri>`;
  return `<feed xmlns="http://www.w3.org/2005/Atom"><author><name>${channel.name}</name>${uri}</author>
    <entry><id>yt:video:ABCDEFG1234</id><yt:videoId>ABCDEFG1234</yt:videoId>
    <title>오산시청 행사 안내</title><published>2026-12-31T15:40:00Z</published>
    <yt:channelId>${channel.id}</yt:channelId>${uri}</entry></feed>`;
}

test("#172 게시판 원문은 열람 링크로만 유지하고 검증된 RSS·Atom만 지도 캐시와 공유한다", async t => {
  const now = Date.parse("2027-01-01T02:00:00+09:00");
  t.mock.timers.enable({ apis: ["Date"], now });
  const expected = [blog, ...Object.values(channels).map(channel => atom + channel.id)];
  const seen = [];
  let offline = false;
  t.mock.method(globalThis, "fetch", async (url, options) => {
    seen.push(url);
    assert.ok(expected.includes(url));
    assert.equal(options.redirect, "error");
    if (offline || (url !== blog && url !== atom + channels.city.id)) throw Error("offline");
    return new Response(sample(url === blog ? null : channels.city));
  });
  const archive = await getSnapshotEvents();
  assert.deepEqual(seen, []);
  assert.equal(archive.source_mode, "snapshot");
  assert.equal(archive.generated_at_kst, "2026-12-30T04:30:35+09:00");
  assert.ok(archive.events.some(row => row.sources.some(s => s.publisher === "오산시의회 언론보도")));
  assert.ok(archive.events.every(row => row.source_type === "official_board" && row.published_at_kst));
  assert.ok(Object.values(archive.board_fetch_status).every(row => row.status === "saved" && row.asOf === archive.generated_at_kst));

  const [result] = await Promise.all([getCitizenEvents(), cityFeed(), channelUploads("city"), getCitizenEvents()]);
  assert.deepEqual(seen.sort(), expected.sort());
  assert.equal(result.source_mode, "mixed");
  assert.equal(result.generated_at_kst, archive.generated_at_kst);
  assert.match(result.fallback_notes.join(" "), /2026-12-30.*저장/);
  assert.deepEqual(result.events.slice(0, 2).map(e => e.title), ["세마동 버스 노선", "오산시청 행사 안내"]);
  assert.equal(result.events[0].category, "traffic_road");
  assert.equal(result.events[0].published_at_kst, "2027-01-01T01:00:00+09:00");
  assert.equal(result.events[1].published_at_kst, "2027-01-01T00:40:00+09:00");
  assert.equal(result.board_fetch_status["오산시 공식 블로그"].asOf, new Date(now).toISOString());
  assert.equal(result.board_fetch_status["오산시립미술관 공식 유튜브"].status, "unavailable");
  assert.ok(result.events.every(row => row.published_at_kst.slice(0, 10) >= "2026-12-03"));
  assert.doesNotMatch(JSON.stringify(result.events), /news\.google\.com|본문 제외/);

  offline = true;
  t.mock.timers.tick(31 * 60_000);
  const fallback = await getCitizenEvents();
  assert.equal(fallback.source_mode, "snapshot");
  assert.equal(fallback.generated_at_kst, archive.generated_at_kst);
  assert.ok(fallback.events.every(row => row.source_type === "official_board"));
  assert.ok(seen.every(url => expected.includes(url)));
});

test("일반·지도·압축 다운로드가 보관된 민간 기사를 공개하지 않는다", async t=>{
  t.mock.timers.enable({apis:["Date"], now:Date.parse("2027-01-01T10:00:00+09:00")});
  const spy=t.mock.method(globalThis,"fetch",()=>{throw Error("unexpected request")});
  const { GET }=await import("../src/app/api/data/[file]/route.ts");
  const {gunzipSync}=await import("node:zlib");
  for(const query of ["","?view=map","?format=gzip","?view=map&format=gzip"]){
    const response=await GET(new Request("https://site.local/api/data/events.json"+query),
      {params:Promise.resolve({file:"events.json"})});
    const archive=JSON.parse(query.includes("gzip")?gunzipSync(new Uint8Array(await response.arrayBuffer())).toString("utf8"):await response.text());
    assert.ok(archive.events.length>0);
    assert.equal(archive.events.length,archive.summary_counts.total_events);
    assert.ok(archive.events.every(article=>article.source_type==="official_board"));
    assert.doesNotMatch(JSON.stringify(archive),/news_clustered|news\.google\.com/);
    assert.equal(archive.summary_counts.clustered_news_events,0);
    assert.ok(archive.verified_services.libraries.length>0);
  }
  assert.equal(spy.mock.callCount(),0);
});
