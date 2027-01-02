import { publisherExpiry } from "./publisher-cache";
import { readDataJson, type EventsFile, type TwinEvent } from "@/lib/data";
import { cached, cachedAt } from "@/lib/live/cache";
import { cityFeed } from "@/lib/live/civic-posts";
import { channels, channelUploads, watchUrl, type Channel } from "@/lib/live/youtube";
import { DAY_MS, seoulDay } from "@/lib/service-day";

const DONG_KEYWORDS: Array<[string, string[]]> = [
  ["중앙동", ["중앙동", "오산동", "부산동", "은계동"]],
  ["대원1동", ["대원1동", "원동"]],
  ["대원2동", ["대원2동", "고현동", "청호동", "갈곶동"]],
  ["남촌동", ["남촌동", "청학동", "가장동", "궐동", "가수동"]],
  ["신장1동", ["신장1동", "수청동", "금암동"]],
  ["신장2동", ["신장2동", "금암동", "세교"]],
  ["세마동", ["세마동", "세교동", "양산동", "지곶동", "외삼미", "내삼미", "서랑동"]],
  ["초평동", ["초평동", "누읍동", "가수동", "두곡동", "탑동", "벌음동", "서동"]],
];

function detectDongs(text: string) {
  const found = DONG_KEYWORDS.filter(([, keys]) => keys.some((key) => text.includes(key))).map(([dong]) => dong);
  return found.length ? found : ["오산시 전체"];
}

function classify(title: string) {
  const t = title;
  if (["도시개발", "지구지정", "구역지정", "개발계획", "지구계획", "세교3", "택지개발", "재개발", "재건축", "도시계획", "공공주택지구"].some((k) => t.includes(k))) return "urban_development";
  if (["채용", "합격자", "임용", "모집", "일자리", "취업", "교육생", "수강생", "강좌", "아카데미"].some((k) => t.includes(k))) return "job_education";
  if (["감염병", "보건", "예방접종", "건강", "간염", "안전", "소방", "화재", "폭설", "한파", "재난"].some((k) => t.includes(k))) return "safety_health";
  if (["시의회", "의원", "조례", "본회의", "정례회", "임시회", "행정사무감사", "의장"].some((k) => t.includes(k))) return "council_news";
  if (["도로", "교통", "버스", "철도", "GTX", "주차", "통제", "우회", "트램", "정류장", "자전거"].some((k) => t.includes(k))) return "traffic_road";
  if (["복지", "지원금", "돌봄", "수당", "바우처", "장학", "어르신", "청년", "출산", "육아", "장애인", "저소득", "기부", "나눔", "후원"].some((k) => t.includes(k))) return "welfare_subsidy";
  if (["축제", "행사", "공연", "전시", "문화", "음악회", "체험", "페스티벌", "페스타", "마라톤", "도서관", "마켓"].some((k) => t.includes(k))) return "event_festival";
  if (["분양", "건축", "공동주택"].some((k) => t.includes(k))) return "urban_development";
  return "notice_policy";
}

type SourceStatus = { status: "saved" | "ok" | "unavailable"; items: number; asOf?: string };
export type EventsPayload = {
  validUntil?: number; partial?:boolean;
  generated_at_kst: string;
  source_mode: "live" | "snapshot" | "mixed";
  fallback_notes: string[];
  events: TwinEvent[];
  verified_services: EventsFile["verified_services"];
  board_fetch_status: Record<string, SourceStatus>;
};

// A board URL is a link for readers only. There is no outbound request to a
// board, a search service or an article in the snapshot or feed path.
const origins = new Set(["https://www.osan.go.kr", "https://www.osancouncil.go.kr", "https://www.osuc.or.kr"]);

function validStamp(stamp: string | null) {
  if (!stamp || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|\+09:00)$/.test(stamp)) return false;
  const at = Date.parse(stamp);
  return Number.isFinite(at) && new Date(stamp.slice(0, 10)).toISOString().slice(0, 10) === stamp.slice(0, 10);
}

export async function getSnapshotEvents(): Promise<EventsPayload> {
  const file = await cached("events:archive", DAY_MS, () => readDataJson<EventsFile>("events.json"));
  const saved = file.generated_at_kst;
  if (!validStamp(saved) || Date.parse(saved) > Date.now()) throw new Error("소식 저장일을 확인하세요.");
  const status: Record<string, SourceStatus> = {};
  const events: TwinEvent[] = [];
  for (const row of file.events) {
    const published = row.published_at_kst;
    if (row.source_type !== "official_board" || !published || !validStamp(published) ||
        Date.parse(published) > Date.parse(saved) || row.title.includes("공시송달")) continue;
    const sources = row.sources.filter(source => {
      const url = URL.parse(source.url);
      return url && !url.username && !url.password && origins.has(url.origin);
    });
    if (!sources.length) continue;
    events.push({ ...row, sources });
    for (const { publisher } of sources) {
      status[publisher] ??= { status: "saved", items: 0, asOf: saved };
      status[publisher].items++;
    }
  }
  return {
    generated_at_kst: saved,
    source_mode: "snapshot",
    fallback_notes: [`기관 게시판은 ${saved.slice(0, 10)}에 저장한 자료예요. 변경 사항은 각 글의 원문에서 확인하세요.`],
    events, verified_services: file.verified_services, board_fetch_status: status,
  };
}

type Release = { title: string; url: string; date: string; time?: string };

async function videos(channel: Channel): Promise<Release[]> {
  const uploads = await channelUploads(channel);
  return uploads.map(row => ({ ...row, url: watchUrl(row.id) }));
}

export async function getCitizenEvents(): Promise<EventsPayload> {
  // The map shares these authenticated publisher identities and 30-minute
  // RSS/Atom caches. Do not extend a publisher's cache by caching the blend.
  const feeds = [
    { publisher: "오산시 공식 블로그", key: "civic:blog:city", read: cityFeed },
    ...(["city", "culture", "art"] as const).map(channel => ({
      publisher: channels[channel].name + " 공식 유튜브",
      key: "place-videos:feed:" + channel,
      read: () => videos(channel),
    })),
  ];
  const [archive, releases] = await Promise.all([
    getSnapshotEvents(),
    Promise.all(feeds.map(feed => feed.read().catch(() => null))),
  ]);
  const now = Date.now();
  const oldest = seoulDay(new Date(now - 29 * DAY_MS)).date;
  const status = archive.board_fetch_status;
  // Keep the archive available to dedicated readers, but never promote old
  // announcements into this month's feed based on a year in their title.
  const events = archive.events.filter(row => row.published_at_kst!.slice(0, 10) >= oldest);
  for (const source of Object.values(status)) source.items = 0;
  for (const row of events) for (const source of row.sources) status[source.publisher].items++;
  const titles = new Set(events.map(row => row.title.replace(/\s+/g, "")));
  const links = new Set(events.flatMap(row => row.sources.map(source => source.url)));
  let added = 0;
  for (const [i, rows] of releases.entries()) {
    const { publisher, key } = feeds[i];
    const at = cachedAt(key);
    const source: SourceStatus = status[publisher] = {
      status: rows ? "ok" : "unavailable", items: 0,
      ...(rows && at ? { asOf: new Date(at).toISOString() } : {}),
    };
    for (const row of rows ?? []) {
      const published = `${row.date}T${row.time ?? "00:00"}:00+09:00`;
      const title = row.title.replace(/\s+/g, "");
      if (!validStamp(published) || row.date < oldest || Date.parse(published) > now ||
          !title || titles.has(title) || links.has(row.url) || /공시송달|선거운동|후원계좌/.test(title)) continue;
      titles.add(title);
      links.add(row.url);
      events.push({
        title: row.title, category: classify(row.title), dongs: detectDongs(row.title),
        published_at_kst: published, source_type: "official_feed",
        sources: [{ publisher, url: row.url, title: row.title }],
      });
      source.items++;
      added++;
    }
  }
  events.sort((a, b) => Date.parse(b.published_at_kst!) - Date.parse(a.published_at_kst!));
  const partial=releases.some(rows=>rows===null);
  const validUntil=publisherExpiry(feeds.flatMap((feed,i)=>releases[i]?[feed.key]:[]),partial?60_000:undefined);
  return { ...archive, validUntil, partial, source_mode: added ? "mixed" : "snapshot", events };
}
