import { mayorFeed, mpBlogFeed } from "@/lib/live/civic-posts";
import { combine, duringTerm, type Entry as Item, type Feed } from "@/lib/civic-feed";
import type { TwinEvent } from "@/lib/data";
import { fetchCouncilPress, getSnapshotEvents } from "@/lib/live/events";
import civic from "@/lib/civic.json";
import { cached, cachedAt, peekCache } from "@/lib/live/cache";

export const dynamic = "force-dynamic";

const channel = "UC4MYU9cTj7bbmw78J29VtuA";
const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channel}`;
const key = "civic:mp-council:" + channel;
const fullTtl = 30 * 60_000;
const retryTtl = 60_000;

function plainTitle(value: string) {
  return value.replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, "&").replace(/&lt;|&gt;|[<>\u202a-\u202e\u2066-\u2069]/gi, "")
    .replace(/\s+/g, " ").trim().slice(0, 180);
}

async function latestVideos(): Promise<Item[]> {
  const response = await fetch(feedUrl, {
    signal: AbortSignal.timeout(3000), redirect: "error", cache: "no-store",
  });
  if (!response.ok) throw new Error("No video feed");
  const xml = await response.text();
  const header = xml.split("<entry>", 1)[0];
  if (!header.includes("<name>미남 차지호</name>") ||
      !header.includes(`<uri>https://www.youtube.com/channel/${channel}</uri>`) ||
      !xml.includes("<entry>")) throw new Error("Unexpected video channel");
  const latestReviewed = civic.filter(item => item.role === "국회의원" && item.url.startsWith("https://www.youtube.com/watch?v="))
    .map(item => item.date).sort().at(-1) ?? "";
  const items: Item[] = [];
  for (const [, entry] of xml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)) {
    if (!entry.includes(`<yt:channelId>${channel}</yt:channelId>`)) continue;
    const id = entry.match(/<yt:videoId>([\w-]{11})<\/yt:videoId>/)?.[1];
    const title = plainTitle(entry.match(/<title>([^<]+)<\/title>/)?.[1] ?? "");
    const published = Date.parse(entry.match(/<published>([^<]+)<\/published>/)?.[1] ?? "");
    if (!id || !title || !Number.isFinite(published) || published > Date.now()) continue;
    const date = new Date(published + 9 * 3600000).toISOString().slice(0, 10);
    // Keep the editorial selection for past dates. Never import descriptions
    // containing donation prompts, contact details or third-party links.
    if (date < latestReviewed || !/오산|국회|의정|상임위|국정감사|청문회|예산안|법안/.test(title) ||
        /후원|구독|선거운동|지지호소/.test(title)) continue;
    items.push({
      role: "국회의원", date, title, stage: "영상 게시",
      time: new Date(published + 9 * 3600000).toISOString().slice(11, 16),
      url: `https://www.youtube.com/watch?v=${id}`,
      source: "차지호 의원 공식 유튜브",
      summary: "",
    });
  }
  return items;
}

function councilNews(rows: TwinEvent[]): Item[] {
  const source = "오산시의회 언론보도";
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const items: Item[] = [];
  for (const row of rows) {
    const publication = row.sources.find(entry => entry.publisher === source);
    const date = row.published_at_kst?.slice(0, 10);
    if (!publication || !date || date > today || !URL.canParse(publication.url)) continue;
    const parsed = new URL(publication.url);
    if (parsed.username || parsed.password || parsed.origin !== "https://www.osancouncil.go.kr" || parsed.pathname !== "/council/kr/pressBBSview.do") continue;
    const uid = parsed.searchParams.get("uid");
    const title = plainTitle(publication.title || row.title);
    const stamp = Date.parse(date);
    if (!title || !uid || !/^[a-f0-9]{32}$/i.test(uid) ||
        !Number.isFinite(stamp) || new Date(stamp).toISOString().slice(0, 10) !== date) continue;
    // Ignore list pagination and search params so the same post only appears once.
    const url = parsed.origin + parsed.pathname + "?uid=" + uid.toUpperCase();
    items.push({ role: "시의회", title, date, source, url, summary: "", stage: "보도 게시" });
  }
  return items;
}

export async function GET() {
  // Keep successful sources warm when a single publisher is unavailable.
  // Coalesce the combined response for only a minute during recovery.
  const previousFeed=peekCache<Feed>(key);
  const ttl=previousFeed?.refreshAt && previousFeed.refreshAt<=Date.now() ? 0 : fullTtl;
  const result = await cached<Feed>(key, ttl, async () => {
    const checkedAt = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 16).replace("T", " ");
    const today = checkedAt.slice(0, 10);
    const mpActive = duringTerm("국회의원", today);
    const mayorActive = duringTerm("오산시장", today);
    const [videos, press, mayor, mpBlog] = await Promise.all([
      mpActive ? cached("civic:videos:" + channel, fullTtl, latestVideos).catch(() => null) : null,
      cached("civic:press", fullTtl, async () => {
        const board = await fetchCouncilPress(4200);
        const articles = councilNews(board.items);
        if (!articles.length) throw new Error("No verified council articles");
        return articles;
      }).catch(() => null),
      mayorActive ? mayorFeed().catch(()=>null) : null,
      mpActive ? mpBlogFeed().catch(()=>null) : null,
    ]);
    const previous = peekCache<Feed>(key)?.items ?? [];
    // Do not keep returning a withdrawn personal text during an outage.
    const blog=mayor ?? [];
    const updates = [
      ...blog.filter(post=>Date.parse(today)-Date.parse(post.date)<30*86400000).map(post=>{
        const item:Item={role:post.role, date:post.date, time:post.time, title:post.title, source:post.source,
          url:post.url, summary:post.summary ?? "", quote:post.quote, stage:post.stage};
        if (/교통|철도|정류장|도로|버스|주차장/.test(post.title)) item.topics=["교통"];
        return item;
      }),
      ...(videos ?? previous.filter(item => item.role === "국회의원")),
      ...(press ?? previous.filter(item => item.role === "시의회")),
    ];
    if (!press && !previous.length) {
      const snapshot = await getSnapshotEvents().catch(() => null);
      if (snapshot) updates.push(...councilNews(snapshot.events));
    }
    const partial = (mayorActive && !mayor) || (mpActive && (!videos || !mpBlog)) || !press;
    const now=Date.now();
    const sources=["civic:press",...(mpActive ? ["civic:videos:"+channel,"civic:blog:mp"] : []),
      ...(mayorActive ? ["civic:blog:mayor"] : [])];
    const refreshAt=partial ? now+retryTtl : Math.min(...sources.map(k=>(cachedAt(k) ?? now)+fullTtl));
    // Always the same public payload. The selected person never leaves the browser.
    return { checkedAt, partial, refreshAt, mpBlog:mpBlog?.slice(0,6), items: combine(updates, today, civic),
      mayorRefreshed: mayor !== null, refreshed: videos !== null, councilRefreshed: press !== null };
  });
  const current = new Date(Date.now() + 9 * 3600000).toISOString().slice(0, 10);
  const seconds=Math.max(0,Math.floor(((result.refreshAt ?? 0)-Date.now())/1000));
  const browserTtl=Math.min(result.partial ? 15 : 60,seconds);
  return Response.json({ ...result, mpBlog:duringTerm("국회의원",current) ? result.mpBlog : undefined,
    items: result.items.filter(item => duringTerm(item.role, current)) }, {
    headers: { "Cache-Control": `public, max-age=${browserTtl}, s-maxage=${seconds}` },
  });
}
