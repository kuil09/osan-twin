import type { TwinEvent } from "./data";
import { getSnapshotEvents } from "./live/events";

const publisher = "오산시청 공지사항";

type Notice = { title: string; date: string; url: string; department: string };
type Notices = { items: Notice[]; fetchedAt: string | null; source: string };

function notices(events: TwinEvent[]): Notice[] {
  const unique = new Map<string, Notice>();
  const today = new Date(Date.now() + 9 * 3600000).toISOString().slice(0,10);
  const oldest = new Date(Date.parse(today) - 29 * 86400000).toISOString().slice(0, 10);
  for (const event of events) {
    const source = event.sources[0];
    const date = event.published_at_kst?.slice(0, 10);
    if (source?.publisher !== publisher || !date || date > today || date < oldest || !URL.canParse(source.url)) continue;
    const url = new URL(source.url);
    const id = url.searchParams.get("bIdx");
    if (url.origin !== "https://www.osan.go.kr" || url.pathname !== "/portal/bbs/view.do" ||
      url.searchParams.get("ptIdx") !== "111" || !id || !/^\d+$/.test(id)) continue;
    // Skip closed invitations and the back issues of the same weekly digest.
    if (!["279370","279338","279331","279329","279301","278999","278988","278951"].includes(id)) continue;
    unique.set(id, { title: event.title, date, url: url.href, department: event.department ?? "" });
  }
  return [...unique.values()].sort((a, b) => b.date.localeCompare(a.date));
}

export async function getOsanNotices(): Promise<Notices> {
  // Only the reviewed, dated archive is available. Do not refresh the stamp
  // on read or query HTML when an item expires.
  const source = publisher + " · 보관 자료";
  const snapshot = await getSnapshotEvents().catch(() => null);
  if (!snapshot) return { items: [], fetchedAt: null, source };
  const items = notices(snapshot.events);
  return { items, fetchedAt: snapshot.generated_at_kst, source };
}
