import { seoulDay } from "@/lib/service-day";

export type ApplicationDates = {
  apply_from?: string | null;
  deadline?: string | null;
  deadline_at?: string | null;
};

// A date with no published cutoff is valid through that date in Korea.
// A timestamp is used only if its Korean date agrees with the notice.
export function applicationTiming(item: ApplicationDates, now = new Date()) {
  const today = seoulDay(now).date;
  const end = item.deadline?.slice(0, 10);
  const start = item.apply_from?.slice(0, 10);
  const parsed = item.deadline_at && /(?:Z|[+-]\d\d:\d\d)$/.test(item.deadline_at)
    ? Date.parse(item.deadline_at) : NaN;
  const at = Number.isFinite(parsed) && seoulDay(new Date(parsed)).date === end ? parsed : null;
  const time = at == null ? "" : new Date(at + 9 * 3600000).toISOString().slice(11,16);
  const expired = at != null ? now.getTime() >= at : !!end && today > end;
  return { expired, at, time, upcoming: !!start && today < start && !expired };
}

export function referenceLabel(url: string | null | undefined) {
  if (!url) return "자세한 안내";
  const {hostname, pathname} = new URL(url);
  if (hostname.endsWith(".osancouncil.go.kr") || hostname === "osancouncil.go.kr") {
    return pathname.includes("/minutes/") ? "시의회 회의록" : "시의회 자료";
  }
  if (hostname.endsWith(".eum.go.kr") || hostname === "eum.go.kr") return "토지이음 고시";
  if (hostname.endsWith(".gg.go.kr")) return "경기도 고시";
  if (hostname.endsWith(".osan.go.kr")) return pathname.includes("/gosi/") ? "오산시 공고" : "오산시 사업 안내";
  return "관련 자료 읽기";
}
