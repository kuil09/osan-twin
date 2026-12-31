import { DAY_MS, seoulDay } from "../service-day";
import { atMinute, activity, type Activity } from "../live/hours";
import type { Site } from "./sites";
import { libraryBreak, libraryDay } from "./libraries";

export function siteSchedule(site: Site, at: Date) {
  if (site.model === "small_library") {
    const hours = libraryDay(site.name, at);
    return { hours, closed: hours === null, reason: hours === null ? "휴관" : "", confirmed: hours !== undefined };
  }
  const { date, day, dayOfMonth, weekday, holiday } = seoulDay(at);
  const calendar = site.closureCalendar?.[date.slice(0, 7)];
  const override = site.hoursByDate?.[date];
  const rest = site.model === "vet" ? "휴진" : "휴점";
  const off = (confirmed: boolean) => ({
    hours: null, closed: true, reason: confirmed ? rest : "정기휴무 예정", confirmed,
  });
  if (calendar?.includes(dayOfMonth)) return off(true);
  if (override) return { hours: override, closed: false, reason:"특별 운영", confirmed:true };
  if (!calendar && site.reportedClosures?.includes(date)) return { ...off(false), reason: rest + " 예정" };
  // Monthly announcements replace the recurring rule, including shifted holidays.
  if (!calendar && !site.yearRound && weekday === 3 && site.closedWednesdays?.includes(Math.ceil(dayOfMonth / 7))) return off(false);
  if (holiday && site.closedHolidays?.some(name => holiday.startsWith(name) && !holiday.includes("대체"))) return off(true);
  const fixed = site.weeklyHours?.[day];
  if (fixed === null) return off(true);
  // A monthly list of closure dates does not specify shortened holiday hours.
  const hours = fixed ?? (holiday && !site.yearRound ? undefined : site.hours);
  return {
    hours, closed: false, reason: site.yearRound ? "연중무휴" : "",
    confirmed: Boolean(hours && !site.hoursCaution && (fixed || site.yearRound || calendar)),
  };
}

export function nextClosure(site: Site, at: Date) {
  if (!site.closureCalendar && !site.closedWednesdays?.length && !site.weeklyHours && !site.closedHolidays?.length && !site.reportedClosures?.length) return null;
  for (let offset = 1; offset <= 62; offset++) {
    const when = new Date(at.getTime() + offset * DAY_MS);
    const plan = siteSchedule(site, when);
    if (plan.closed) return {date:seoulDay(when).date, confirmed:plan.confirmed};
  }
  return null;
}

export function siteActivity(site: Site, at = new Date()): Activity {
  const plan = siteSchedule(site, at);
  if (plan.closed) return { tone: "closed", text: "오늘 " + plan.reason };
  if (site.model === "small_library") {
    return activity(atMinute(seoulDay(at).minute, plan.hours, libraryBreak(site.name)), "library");
  }
  // Conflicting directory hours are reference-only in the detail panel.
  if (site.hoursCaution && !plan.confirmed) return { tone: "unknown", text: "" };
  const previous = siteSchedule(site, new Date(at.getTime()-DAY_MS));
  const state = atMinute(seoulDay(at).minute, plan.hours ?? undefined, site.breakHours, previous.hours);
  return activity(state, site.model);
}

export function siteStatus(site: Site, at = new Date()) {
  return siteActivity(site, at).text;
}
