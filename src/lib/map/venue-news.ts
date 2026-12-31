import { haversineM } from "@/lib/format";

type Position = { lat: number; lon: number };
type VenueMarker = Position & { id: string; label: string; kind: string; lines?: string[] };
type Article = { id: string; place?: string | null; dong?: string; lat: number | null; lon: number | null; url?: string | null };
type VenueGroup<T> = Position & { name: string; venue: boolean; items: T[] };

const facilityIds: Record<string, [string,string]> = {
  "www.osanidream.or.kr": ["/news/board_view.asp","sn"],
  "english.osanmv.com": ["/html/board/moim00.asp","idx_num"],
  "www.osansports.or.kr": ["/fmcs/34","action-value"],
  "www.odycenter.or.kr": ["/news/news__list.html","uid"],
  "onycc.or.kr": ["/bbs/board.php","wr_id"],
  "www.osgwc.or.kr": ["/bbs/","seq"],
  "www.osanwelfare.co.kr": ["/bbs/","seq"],
};

// A library branch and the integrated portal can serve the same post under
// different paths. Never use a shared list page as the identity of an article.
export function bulletinId(url?: string | null) {
  if (!url) return;
  try {
    const parsed = new URL(url);
    const post = parsed.searchParams.get("postIdx");
    if (parsed.hostname === "www.osanlibrary.go.kr" && post) return "library:" + post;
    const spec=facilityIds[parsed.hostname];
    if (spec && parsed.pathname===spec[0] && parsed.searchParams.has(spec[1])) {
      parsed.hash="";
      parsed.searchParams.sort();
      return parsed.href;
    }
    const city = parsed.searchParams.get("bIdx");
    if (parsed.hostname === "www.osan.go.kr" && city) return "city:" + city;
  } catch { return; }
}

// Only use the building that actually hosts the listed tenant.
const hostNames:Record<string,string> = {
  "세교복지타운 수영장":"세교복지타운",
  "오산세교종합사회복지관":"세교복지타운",
  "오산남부청소년문화의집":"오산남부종합사회복지관",
  "죽미체육공원":"죽미체육공원 다목적체육관",
};

function key(name: string) {
  return name.replace(/\s/g, "").replace(/^오산시(?=.+도서관$)/, "").replace(/주민자치센터|주민센터/g, "행정복지센터");
}

export function groupVenueNews<T extends Article>(
  items: T[], markers: VenueMarker[], places: { id: string; name: string }[],
  sites: readonly (Position & { name: string })[],
) {
  const groups = new Map<string, VenueGroup<T>>();
  const names = new Map(places.map(p => [p.id, p.name]));
  const anchors = [
    ...markers.filter(m => m.kind !== "home" && m.kind !== "stop").map(m => ({
      name: m.lines?.[0] || names.get(m.id) || m.label, lat: m.lat, lon: m.lon,
      markerId: m.kind === "library" || m.kind === "life" ? m.id : undefined,
    })),
    ...sites.map(site => ({ name: site.name, lat: site.lat, lon: site.lon, markerId: undefined })),
  ];
  for (const item of items) {
    const { lat, lon } = item;
    if (lat == null || lon == null) continue;
    const title = item.place?.split(/\s*[(,]| 내 | 대공연장/)[0].trim() || "";
    const normalized = key(hostNames[title] ?? title);
    // Multiple tenants can share exact coordinates (청학도서관, 남촌동).
    // Match a named campus, including its individual schools, before grouping.
    const anchor = normalized && anchors.find(a =>
      Math.abs(a.lat - lat) < .001 && Math.abs(a.lon - lon) < .0015 &&
      a.name.split(" · ").some(n => key(n) === normalized) && haversineM(lat, lon, a.lat, a.lon) < 110
    ) || undefined;
    const name = anchor?.name || title || item.dong || "동네 소식";
    const existing = !anchor && normalized ? [...groups.entries()].find(([, group]) =>
      key(group.name) === normalized && haversineM(group.lat, group.lon, lat, lon) < 110
    ) : undefined;
    const id = anchor?.markerId ?? existing?.[0] ?? `venue:${anchor?.lat ?? lat},${anchor?.lon ?? lon}:${name}`;
    const group: VenueGroup<T> = groups.get(id) ?? {
      name, lat: anchor?.lat ?? lat, lon: anchor?.lon ?? lon, venue: Boolean(anchor), items: [],
    };
    const post = bulletinId(item.url);
    if (!group.items.some(entry => entry.id === item.id || (post && bulletinId(entry.url) === post))) group.items.push(item);
    groups.set(id, group);
  }
  return groups;
}
