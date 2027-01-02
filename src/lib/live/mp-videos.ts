import type { Entry as Item } from "../civic-feed";
import civic from "../civic.json";
import { atomHeader, readFeedXml } from "./feed-xml";

export const channel = "UC4MYU9cTj7bbmw78J29VtuA";
const feedUrl = `https://www.youtube.com/feeds/videos.xml?channel_id=${channel}`;
export function plainTitle(value: string) {
  return value.replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'")
    .replace(/&amp;/g, "&").replace(/&lt;|&gt;|[<>\u202a-\u202e\u2066-\u2069]/gi, "")
    .replace(/\s+/g, " ").trim().slice(0, 180);
}

export async function latestVideos(): Promise<Item[]> {
  const response = await fetch(feedUrl, {
    signal: AbortSignal.timeout(3000), redirect: "error", cache: "no-store",
  });
  const xml = await readFeedXml(response);
  const header = atomHeader(xml);
  if (!header.includes("<name>미남 차지호</name>") ||
      !header.includes(`<uri>https://www.youtube.com/channel/${channel}</uri>`)) throw new Error("Unexpected video channel");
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
