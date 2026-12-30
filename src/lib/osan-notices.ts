import type { TwinEvent } from "./data";
import { cached, peekCache } from "./live/cache";
import { fetchCityNotices, getSnapshotEvents } from "./live/events";

const publisher = "오산시청 공지사항";
const key = "osan:city-notices";
const ttl = 30 * 60_000;

type Notice = { title: string; date: string; url: string; department: string };
type Notices = { items: Notice[]; fetchedAt: string | null; source: string };

function notices(events: TwinEvent[]): Notice[] {
  const unique = new Map<string, Notice>();
  const oldest = new Date(Date.now() + 9 * 3600000 - 30 * 86400000).toISOString().slice(0, 10);
  for (const event of events) {
    const source = event.sources[0];
    const date = event.published_at_kst?.slice(0, 10);
    if (source?.publisher !== publisher || !date || date < oldest || !URL.canParse(source.url)) continue;
    const url = new URL(source.url);
    const id = url.searchParams.get("bIdx");
    if (url.origin !== "https://www.osan.go.kr" || url.pathname !== "/portal/bbs/view.do" ||
      url.searchParams.get("ptIdx") !== "111" || !id || !/^\d+$/.test(id)) continue;
    unique.set(id, { title: event.title, date, url: url.href, department: event.department ?? "" });
  }
  return [...unique.values()].sort((a, b) => b.date.localeCompare(a.date));
}

export async function getOsanNotices(): Promise<Notices> {
  return cached(key, ttl, async () => {
    try {
      const { items } = await fetchCityNotices(4000);
      const fresh = notices(items);
      if (fresh.length) return { items: fresh, fetchedAt: new Date().toISOString(), source: publisher };
    } catch {
      // The public board may change markup or be unreachable from this region.
    }
    const source = publisher + " · 저장본";
    const previous = peekCache<Notices>(key);
    if (previous?.items.length && previous.fetchedAt && Date.now() - Date.parse(previous.fetchedAt) < 30 * 86400000) {
      return { ...previous, source };
    }
    const snapshot = await getSnapshotEvents().catch(() => null);
    if (!snapshot) return { items: [], fetchedAt: null, source };
    const items = notices(snapshot.events);
    return { items, fetchedAt: items.length ? snapshot.generated_at_kst : null, source };
  });
}
