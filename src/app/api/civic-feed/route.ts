import { channel, latestVideos, plainTitle } from "@/lib/live/mp-videos";
import { publisherExpiry, publisherTtl, publicationHeaders } from "@/lib/live/publisher-cache";
import { mayorFeed, mpBlogFeed } from "@/lib/live/civic-posts";
import { combine, duringTerm, type Entry as Item, type Feed } from "@/lib/civic-feed";
import type { TwinEvent } from "@/lib/data";
import { getSnapshotEvents } from "@/lib/live/events";
import civic from "@/lib/civic.json";
import { cached, peekCache } from "@/lib/live/cache";

export const dynamic = "force-dynamic";

const key = "civic:mp-council:" + channel;
const fullTtl = publisherTtl;
const retryTtl = 60_000;

function councilNews(rows: TwinEvent[], saved: string): Item[] {
  const source = "오산시의회 언론보도";
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const items: Item[] = [];
  for (const row of rows) {
    const publication = row.sources.find(entry => entry.publisher === source);
    const date = row.published_at_kst?.slice(0, 10);
    if (!publication || !date || date > today || date > saved || !URL.canParse(publication.url)) continue;
    const parsed = new URL(publication.url);
    if (parsed.username || parsed.password || parsed.origin !== "https://www.osancouncil.go.kr" || parsed.pathname !== "/council/kr/pressBBSview.do") continue;
    const uid = parsed.searchParams.get("uid");
    const title = plainTitle(publication.title || row.title);
    const stamp = Date.parse(date);
    if (!title || !uid || !/^[a-f0-9]{32}$/i.test(uid) ||
        !Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== date) continue;
    // Ignore list pagination and search params so the same post only appears once.
    const url = parsed.origin + parsed.pathname + "?uid=" + uid.toUpperCase();
    items.push({ role: "시의회", title, date, source: source + " · " + saved + " 저장본", url, summary: "", stage: "보도 게시" });
  }
  return items;
}

export async function GET(request:Request) {
  if (request && new URL(request.url).search) return new Response(null,{status:400,headers:{"Cache-Control":"no-store"}});
  // Keep successful sources warm when a single publisher is unavailable.
  // Coalesce the combined response for only a minute during recovery.
  const previousFeed=peekCache<Feed>(key);
  const ttl=previousFeed?.refreshAt && previousFeed.refreshAt<=Date.now() ? 0 : fullTtl;
  const result = await cached<Feed>(key, ttl, async () => {
    const checkedAt = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 16).replace("T", " ");
    const today = checkedAt.slice(0, 10);
    const mpActive = duringTerm("국회의원", today);
    const mayorActive = duringTerm("오산시장", today);
    const [videos, archive, mayor, mpBlog] = await Promise.all([
      mpActive ? cached("civic:videos:" + channel, fullTtl, latestVideos).catch(() => null) : null,
      // Council web pages are for the user's original links only.
      getSnapshotEvents().catch(() => null),
      mayorActive ? mayorFeed().catch(()=>null) : null,
      mpActive ? mpBlogFeed().catch(()=>null) : null,
    ]);
    // Do not keep returning a withdrawn personal text during an outage.
    const blog=mayor ?? [];
    const councilAsOf = archive?.generated_at_kst.slice(0, 10);
    const updates = [
      ...blog.filter(post=>Date.parse(today)-Date.parse(post.date)<30*86400000).map(post=>{
        const item:Item={role:post.role, date:post.date, time:post.time, title:post.title, source:post.source,
          url:post.url, summary:post.summary ?? "", quote:post.quote, stage:post.stage};
        if (/교통|철도|정류장|도로|버스|주차장/.test(post.title)) item.topics=["교통"];
        return item;
      }),
      ...(videos ?? []),
      ...(archive && councilAsOf ? councilNews(archive.events, councilAsOf) : []),
    ];
    // A saved source is not an outage. Retry only failed RSS/Atom publishers.
    const partial = (mayorActive && !mayor) || (mpActive && (!videos || !mpBlog));
    const now=Date.now();
    const sources=[...(videos?["civic:videos:"+channel]:[]),...(mpBlog?["civic:blog:mp"]:[]),
      ...(mayor?["civic:blog:mayor"]:[])];
    const refreshAt=publisherExpiry(sources,partial?retryTtl:fullTtl,now);
    // Always the same public payload. The selected person never leaves the browser.
    return { checkedAt, partial, refreshAt, mpBlog:mpBlog?.slice(0,6), items: combine(updates, today, civic),
      mayorRefreshed: mayor !== null, refreshed: videos !== null, councilRefreshed: false, councilAsOf };
  });
  const current = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  return Response.json({ ...result, validUntil:result.refreshAt, mpBlog:duringTerm("국회의원",current) ? result.mpBlog : undefined,
    items: result.items.filter(item => duringTerm(item.role, current)) }, {
    headers:publicationHeaders(result.refreshAt ?? 0, result.partial),
  });
}
