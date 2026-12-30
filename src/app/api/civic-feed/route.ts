import civic from "@/lib/civic.json";
import { cached, peekCache } from "@/lib/live/cache";

export const dynamic = "force-dynamic";

const channel = "UC4MYU9cTj7bbmw78J29VtuA";
const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channel}`;
const key = "civic:mp:" + channel;
type Item = (typeof civic)[number];
type Feed = { items: Item[]; refreshed: boolean };

function plainTitle(value: string) {
  return value.replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, "&").replace(/&lt;|&gt;|[<>\u202a-\u202e\u2066-\u2069]/gi, "")
    .replace(/\s+/g, " ").trim().slice(0, 180);
}

async function latestVideos(): Promise<Item[]> {
  const response = await fetch(feedUrl, {
    signal: AbortSignal.timeout(3000), redirect: "error", cache: "no-store",
  });
  if (!response.ok) return [];
  const xml = await response.text();
  if (!xml.includes(`<uri>https://www.youtube.com/channel/${channel}</uri>`)) return [];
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
    if (date < latestReviewed) continue;
    items.push({
      role: "국회의원", date, title,
      url: `https://www.youtube.com/watch?v=${id}`,
      source: "차지호 의원 공식 유튜브",
      summary: "차지호 의원이 공개한 영상입니다. 자세한 내용은 원본 영상에서 확인하세요.",
    });
  }
  return items;
}

function combine(videos: Item[]) {
  // Curated summaries take precedence for the same publication.
  const items = [...new Map([...videos, ...civic].map(item => [item.url, item])).values()];
  const counts = new Map<string, number>();
  return items.sort((a, b) => b.date.localeCompare(a.date)).filter(item => {
    const count = counts.get(item.role) ?? 0;
    counts.set(item.role, count + 1);
    return count < 5;
  });
}

export async function GET() {
  const result = await cached<Feed>(key, 30 * 60_000, async () => {
    const videos = await latestVideos().catch(() => []);
    return videos.length
      ? { items: combine(videos), refreshed: true }
      : { items: peekCache<Feed>(key)?.items ?? combine([]), refreshed: false };
  });
  return Response.json(result, { headers: { "Cache-Control": "public, max-age=60, s-maxage=1800" } });
}
