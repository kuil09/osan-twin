import type { Site } from "./sites";

export function siteStatus(site: Site, at = new Date()) {
  if (!site.hours) return site.model === "grocery" || site.model === "mart" ? "영업시간 미확인" : "";
  const kst = new Date(at.getTime() + 9 * 3600000);
  const week = Math.ceil(kst.getUTCDate() / 7);
  if (kst.getUTCDay() === 3 && site.closedWednesdays?.includes(week)) return "오늘 정기휴무";
  const [start,end] = site.hours.split("-");
  const now = kst.getUTCHours() * 100 + kst.getUTCMinutes();
  const clock = (s: string) => s.slice(0,2) + ":" + s.slice(2);
  if (now < Number(start)) return clock(start) + " 영업 시작";
  if (now >= Number(end)) return "영업 종료";
  const remaining = +end.slice(0,2)*60 + +end.slice(2) - kst.getUTCHours()*60 - kst.getUTCMinutes();
  return (remaining <= 30 ? "곧 마감" : "영업 중") + " · " + clock(end) + "까지";
}
