import { portalList } from "./portal-board";
import { readDataJson, type EventsFile, type TwinEvent } from "@/lib/data";
import { cached } from "@/lib/live/cache";
import { fetchText } from "@/lib/live/sanitize";

const BOARDS = [
  ["오산시청 공지사항", "https://www.osan.go.kr/portal/bbs/list.do?ptIdx=111&mId=0301010000", "osan_bbs", "auto", 15],
  ["오산시청 고시/공고", "https://www.osan.go.kr/portal/saeol/gosi/list.do?mId=0302010000", "osan_gosi", "auto", 15],
  ["오산시청 보도자료", "https://www.osan.go.kr/portal/bbs/list.do?ptIdx=588&mId=0301080000", "osan_bbs", "auto", 10],
  ["오산시청 행사/교육", "https://www.osan.go.kr/portal/bbs/list.do?ptIdx=183&mId=0301050000", "osan_bbs", "auto", 10],
  ["오산시청 채용공고", "https://www.osan.go.kr/portal/saeol/gosi/list.do?seCode=05&mId=0302040000", "osan_gosi", "job_education", 10],
  ["오산시청 시험/취업", "https://www.osan.go.kr/portal/bbs/list.do?ptIdx=185&mId=0302030000", "osan_bbs", "job_education", 8],
  ["오산시보건소 공지사항", "https://www.osan.go.kr/branch/bbs/list.do?ptIdx=111&mId=0109020000", "osan_bbs", "auto", 15],
  ["오산시의회 공지사항", "https://www.osancouncil.go.kr/council/kr/noticeBBS.do", "council", "council_news", 8],
  ["오산시의회 언론보도", "https://www.osancouncil.go.kr/council/kr/pressBBS.do", "council", "council_news", 8],
  ["오산도시공사 소식알림", "https://www.osuc.or.kr/brd/board/385/L/menu/269", "osuc", "auto", 8],
  ["오산도시공사 채용공고", "https://www.osuc.or.kr/brd/board/389/L/menu/274", "osuc", "job_education", 8],
] as const;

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

const NEWS_QUERIES = [
  "오산시 공지 OR 고시 OR 정책",
  "오산시 축제 OR 행사 OR 공연 OR 도서관",
  "오산시 복지 OR 지원금 OR 돌봄 OR 청년",
  "오산시의회 OR 오산시 교통 OR 도로 OR 세교",
];

function decode(text: string) {
  return text
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
}

function plain(html: string) {
  return decode(html.replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();
}

function isoDate(raw: string) {
  const match = raw.match(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  if (!match) return null;
  return `${match[1]}-${match[2].padStart(2, "0")}-${match[3].padStart(2, "0")}T00:00:00+09:00`;
}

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

function cutoffIso() {
  const cutoff = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000);
  const kst = new Date(cutoff.getTime() + 9 * 60 * 60 * 1000);
  return `${kst.getUTCFullYear()}-${String(kst.getUTCMonth() + 1).padStart(2, "0")}-${String(kst.getUTCDate()).padStart(2, "0")}T00:00:00+09:00`;
}

function recent(iso: string | null, title: string, cutoff: string) {
  if (!iso) return false;
  return iso >= cutoff || title.includes("2027");
}

function absoluteUrl(base: string, href: string) {
  try {
    return new URL(href, base).toString();
  } catch {
    return base;
  }
}

async function scrapeBoard(
  label: string,
  url: string,
  kind: string,
  defaultCat: string,
  maxItems: number,
  cutoff: string,
  timeoutMs = 20000,
): Promise<{ items: TwinEvent[]; status: string }> {
  let html = "";
  try {
    html = await fetchText(url, timeoutMs);
  } catch {
    return { items: [], status: "fetch_failed" };
  }
  const table = html.match(/<tbody[^>]*>([\s\S]*?)<\/tbody>/i);
  if (!table) return { items: [], status: "no_table" };
  const items: TwinEvent[] = [];
  for (const tr of table[1].match(/<tr[^>]*>[\s\S]*?<\/tr>/gi) ?? []) {
    let title = "";
    let link = url;
    let dept: string | null = null;
    if (kind === "osan_bbs" || kind === "osan_gosi") {
      const titleCell = tr.match(/<td[^>]*class="[^"]*list_tit[^"]*"[^>]*>([\s\S]*?)<\/td>/i);
      if (!titleCell) continue;
      title = plain(titleCell[1].replace(/<img[^>]*>/gi, ""));
      const go = tr.match(/goTo\.view\('[^']*','(\d+)','(\d+)','(\d+)'\)/);
      const action = tr.match(/data-action="([^"]+)"/);
      if (go) {
        const base = url.includes("/branch/") ? "/branch/bbs/view.do" : "/portal/bbs/view.do";
        link = `https://www.osan.go.kr${base}?bIdx=${go[1]}&ptIdx=${go[2]}&mId=${go[3]}`;
      } else if (action) {
        link = absoluteUrl("https://www.osan.go.kr", decode(action[1]));
      }
      const deptMatch = tr.match(/class="list_dept"[^>]*>([\s\S]*?)<\/td>|class="list_part"[^>]*>([\s\S]*?)<\/td>|class="list_write"[^>]*>([\s\S]*?)<\/td>/i);
      if (deptMatch) dept = plain(deptMatch[1] || deptMatch[2] || deptMatch[3] || "");
    } else {
      const anchor = tr.match(/<a[^>]+href="([^"]+)"[^>]*>([\s\S]*?)<\/a>/i);
      if (!anchor) continue;
      title = plain(anchor[2]);
      if (!anchor[1].startsWith("javascript") && anchor[1] !== "#") {
        const origin = kind === "council" ? "https://www.osancouncil.go.kr/" : "https://www.osuc.or.kr/";
        link = absoluteUrl(origin, decode(anchor[1]));
      }
    }
    if (!title || title.length < 4) continue;
    const dateCell = tr.match(/<td[^>]*class="[^"]*(?:list_date|date)[^"]*"[^>]*>([\s\S]*?)<\/td>/i);
    const dateMatch = (dateCell ? plain(dateCell[1]) : plain(tr)).match(/\d{4}[-./]\d{2}[-./]\d{2}/);
    const iso = dateMatch ? isoDate(dateMatch[0]) : null;
    if (label === "오산시보건소 공지사항" && dept && dept !== "보건소") continue;
    if (!recent(iso, title, cutoff)) continue;
    if (title.includes("공시송달")) continue;
    items.push({
      title: title.slice(0, 180),
      category: defaultCat === "auto" ? classify(title) : defaultCat,
      published_at_kst: iso,
      dongs: detectDongs(title),
      source_type: "official_board",
      sources: [{ publisher: label, url: link, title: title.slice(0, 180) }],
      summary: `${label} 공식 게시물${dept ? ` (${dept})` : ""}`,
      ...(dept ? { department: dept } : {}),
    });
    if (items.length >= maxItems) break;
  }
  return { items, status: "ok" };
}

function newsNorm(title: string) {
  return title
    .replace(/\s*[-–|]\s*[^-–|]{2,25}$/, "")
    .replace(/^\[[^\]]*\]\s*/, "")
    .replace(/[\[\]()<>「」『』'‘’"“”·,.:;!?…\-~/]/g, "")
    .replace(/\s+/g, "");
}

function bigrams(text: string) {
  if (text.length < 2) return new Set([text]);
  const out = new Set<string>();
  for (let i = 0; i < text.length - 1; i += 1) out.add(text.slice(i, i + 2));
  return out;
}

function tokens(title: string) {
  const cleaned = title
    .replace(/\s*[-–|]\s*[^-–|]{2,25}$/, "")
    .replace(/[\[\]()<>「」『』'‘’"“”·,.:;!?…\-~/]/g, " ");
  const stop = new Set(["오산시", "오산", "경기도", "경기", "개최", "추진", "진행", "실시", "오산시,"]);
  const out = new Set<string>();
  for (const raw of cleaned.split(/\s+/)) {
    const word = raw.trim();
    if (word.length < 2 || stop.has(word)) continue;
    out.add(word);
    const stripped = word.replace(/(에서|으로|에게|까지|부터|은|는|이|가|을|를|의|에|도|와|과|로)$/, "");
    if (stripped.length >= 2) out.add(stripped);
  }
  return out;
}

function daysApart(a: string, b: string) {
  const left = Date.parse(a);
  const right = Date.parse(b);
  if (Number.isNaN(left) || Number.isNaN(right)) return 99;
  return Math.abs(left - right) / 86400000;
}

function sameStory(a: { title: string; published_at_kst: string | null }, b: { title: string; published_at_kst: string | null }) {
  if (daysApart(a.published_at_kst ?? "", b.published_at_kst ?? "") > 10) return false;
  const na = newsNorm(a.title);
  const nb = newsNorm(b.title);
  const ba = bigrams(na);
  const bb = bigrams(nb);
  const interB = [...ba].filter((item) => bb.has(item)).length;
  const bj = interB / Math.max(1, new Set([...ba, ...bb]).size);
  const ta = tokens(a.title);
  const tb = tokens(b.title);
  const inter = [...ta].filter((item) => tb.has(item)).length;
  const tj = inter / Math.max(1, new Set([...ta, ...tb]).size);
  const contain = interB / Math.max(1, Math.min(ba.size, bb.size));
  const nameHit =
    [...ta].some((word) => word.length >= 3 && !/^[\d년월일]+$/.test(word) && nb.includes(word)) ||
    [...tb].some((word) => word.length >= 3 && !/^[\d년월일]+$/.test(word) && na.includes(word));
  return bj >= 0.34 || tj >= 0.3 || (inter >= 2 && contain >= 0.5) || inter >= 3 || (nameHit && contain >= 0.4);
}

function clusterNews(articles: Array<{ title: string; publisher: string; url: string; published_at_kst: string | null }>) {
  const sorted = [...articles].sort((a, b) => (b.published_at_kst ?? "").localeCompare(a.published_at_kst ?? ""));
  const clusters: Array<typeof sorted> = [];
  for (const article of sorted) {
    const target = clusters.find((cluster) => cluster.some((member) => sameStory(article, member)));
    if (target) target.push(article);
    else clusters.push([article]);
  }
  return clusters.slice(0, 45).map((members) => {
    const head = members[0];
    const sources: Array<{ publisher: string; url: string; title: string }> = [];
    for (const member of members) {
      if (!sources.some((source) => source.publisher === member.publisher && source.url === member.url)) {
        sources.push({ publisher: member.publisher, url: member.url, title: member.title });
      }
    }
    const publishers = [...new Set(sources.slice(0, 3).map((source) => source.publisher))].join(", ");
    return {
      title: head.title,
      category: classify(head.title),
      published_at_kst: head.published_at_kst,
      dongs: detectDongs(head.title),
      source_type: "news_clustered",
      sources,
      summary: `${publishers}${sources.length > 3 ? ` 외 ${sources.length - 3}개 매체 보도` : ` (${sources.length}개 매체)`}`,
    } satisfies TwinEvent;
  });
}

function parseRss(xml: string) {
  const items = [];
  for (const block of xml.match(/<item>[\s\S]*?<\/item>/gi) ?? []) {
    const title = plain((block.match(/<title>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/<!\[CDATA\[|\]\]>/g, ""));
    const link = plain((block.match(/<link>([\s\S]*?)<\/link>/i)?.[1] ?? "").replace(/<!\[CDATA\[|\]\]>/g, ""));
    const pub = plain(block.match(/<pubDate>([\s\S]*?)<\/pubDate>/i)?.[1] ?? "");
    const publisher = plain((block.match(/<source[^>]*>([\s\S]*?)<\/source>/i)?.[1] ?? "언론보도").replace(/<!\[CDATA\[|\]\]>/g, ""));
    items.push({ title, link, pub, publisher });
  }
  return items;
}

async function fetchNews(cutoff: string) {
  const articles: Array<{ title: string; publisher: string; url: string; published_at_kst: string | null }> = [];
  const seen = new Set<string>();
  for (const query of NEWS_QUERIES) {
    const url = `https://news.google.com/rss/search?q=${encodeURIComponent(query)}&hl=ko&gl=KR&ceid=KR:ko`;
    let xml = "";
    try {
      xml = await fetchText(url, 15000);
    } catch {
      continue;
    }
    for (const item of parseRss(xml).slice(0, 25)) {
      if (!item.title || !item.link || seen.has(item.link) || !item.title.includes("오산")) continue;
      const parsed = Date.parse(item.pub);
      const iso = Number.isNaN(parsed) ? isoDate(item.pub) : new Date(parsed).toISOString();
      const clean = item.title.replace(new RegExp(`\\s*[-–]\\s*${item.publisher.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`), "").trim();
      if (!recent(iso, clean, cutoff)) continue;
      seen.add(item.link);
      articles.push({ title: clean, publisher: item.publisher, url: item.link, published_at_kst: iso });
    }
  }
  if (!articles.length) throw new Error("뉴스 RSS를 가져오지 못했습니다");
  return clusterNews(articles);
}

function dedupeOfficial(items: TwinEvent[]) {
  const byTitle = new Map<string, TwinEvent>();
  for (const item of items) {
    if (item.title.includes("공시송달")) continue;
    const key = item.title.replace(/\s+/g, " ").trim();
    const current = byTitle.get(key);
    if (!current) {
      byTitle.set(key, { ...item, sources: [...item.sources] });
      continue;
    }
    for (const source of item.sources) {
      if (!current.sources.some((existing) => existing.publisher === source.publisher)) current.sources.push(source);
    }
  }
  return [...byTitle.values()];
}

// Share the same origin request and account-wide reservation as the public
// notice tab. Source publication dates remain separate from retrieval time.
async function fetchCityNotices(): Promise<{items:TwinEvent[];status:string}> {
  const result=await portalList("notice");
  if(!result)return {items:[],status:"fetch_failed"};
  return {
    status: result.stale ? "saved" : "ok",
    items: result.items.map(row=>({
      title: row.title, category: classify(row.title), dongs: detectDongs(row.title),
      source_type: "official_board", department: row.department,
      published_at_kst: row.date+"T00:00:00+09:00",
      sources: [{ publisher:BOARDS[0][0], url:row.url, title:row.title }],
    })),
  };
}

/** Only the official council press board, independently of news RSS. */
export function fetchCouncilPress(timeoutMs: number) {
  const [name, url, kind, category, limit] = BOARDS.find(([label]) => label === "오산시의회 언론보도")!;
  return scrapeBoard(name, url, kind, category, limit, cutoffIso(), timeoutMs);
}

export type EventsPayload = {
  generated_at_kst: string;
  source_mode: "live" | "snapshot" | "mixed";
  fallback_notes: string[];
  events: TwinEvent[];
  verified_services: EventsFile["verified_services"];
  board_fetch_status: Record<string, { status: string; items: number }>;
};

async function refreshEvents(): Promise<EventsPayload> {
  const snapshot = await readDataJson<EventsFile>("events.json");
  const cutoff = cutoffIso();
  const notes: string[] = [];
  const status: Record<string, { status: string; items: number }> = {};
  const official: TwinEvent[] = [];
  const oldOfficial = snapshot.events.filter((event) => event.source_type === "official_board");

  const boardResults = await Promise.all(
    BOARDS.map(async ([label, url, kind, cat, limit]) => {
      const result = label === BOARDS[0][0] ? await fetchCityNotices() : await scrapeBoard(label, url, kind, cat, limit, cutoff);
      return { label, result };
    }),
  );

  for (const { label, result } of boardResults) {
    if (result.status === "saved" && result.items.length) {
      notes.push(label+"은 직전에 저장한 자료입니다.");
      status[label]={status:result.status, items:result.items.length};
      official.push(...result.items);
    } else if (result.status !== "ok" || result.items.length === 0) {
      const kept = oldOfficial.filter((event) => event.sources[0]?.publisher === label);
      status[label] = { status: result.status === "ok" ? "empty_fallback" : result.status, items: kept.length };
      official.push(...kept);
      notes.push(`${label}: 실시간 수집이 되지 않아 저장된 목록을 표시합니다.`);
    } else {
      status[label] = { status: "ok", items: result.items.length };
      official.push(...result.items);
    }
  }

  let news: TwinEvent[] = [];
  try {
    news = await fetchNews(cutoff);
  } catch {
    news = snapshot.events.filter((event) => event.source_type === "news_clustered");
    notes.push("뉴스 피드를 갱신하지 못해 저장된 소식을 표시합니다.");
  }

  const events = [...dedupeOfficial(official), ...news].sort((a, b) =>
    (b.published_at_kst ?? "").localeCompare(a.published_at_kst ?? ""),
  );
  const liveBoards = Object.values(status).filter((item) => item.status === "ok").length;
  const source_mode = notes.length === 0 ? "live" : liveBoards > 0 || news.length > 0 ? "mixed" : "snapshot";

  return {
    generated_at_kst: new Date().toISOString(),
    source_mode,
    fallback_notes: notes,
    events,
    verified_services: snapshot.verified_services,
    board_fetch_status: status,
  };
}

export async function getSnapshotEvents(): Promise<EventsPayload> {
  const snapshot = await readDataJson<EventsFile>("events.json");
  return {
    generated_at_kst: snapshot.generated_at_kst,
    source_mode: "snapshot",
    fallback_notes: [],
    events: snapshot.events,
    verified_services: snapshot.verified_services,
    board_fetch_status: snapshot.board_fetch_status ?? {},
  };
}

export async function getCitizenEvents(): Promise<EventsPayload> {
  try {
    return await cached("events", 90 * 60 * 1000, refreshEvents);
  } catch {
    const snapshot = await readDataJson<EventsFile>("events.json");
    return {
      generated_at_kst: snapshot.generated_at_kst,
      source_mode: "snapshot",
      fallback_notes: ["소식 갱신에 실패해 저장된 목록을 표시합니다."],
      events: snapshot.events,
      verified_services: snapshot.verified_services,
      board_fetch_status: snapshot.board_fetch_status ?? {},
    };
  }
}
