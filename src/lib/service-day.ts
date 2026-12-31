import calendar from "./korean-holidays.json";

export const DAY_MS = 86_400_000;
const KST = 9 * 3_600_000;
const names = ["일", "월", "화", "수", "목", "금", "토"];
const holidays: Record<string, string | undefined> = calendar;
export const holidayDates = new Set(Object.keys(calendar));

/** Return the Korean civil day regardless of the browser or server timezone. */
export function seoulDay(at: Date) {
  const kst = new Date(at.getTime() + KST);
  const date = kst.toISOString().slice(0, 10);
  const weekday = kst.getUTCDay() || 7;
  const holiday = holidays[date] ?? "";
  const train: "weekday" | "saturday" | "holiday" = holiday || weekday === 7
    ? "holiday" : weekday === 6 ? "saturday" : "weekday";
  return {
    date, weekday, holiday, train, day: holiday ? "holiday" : String(weekday),
    name: names[weekday % 7], minute: kst.getUTCHours() * 60 + kst.getUTCMinutes(),
    dayOfMonth: kst.getUTCDate(), month: kst.getUTCMonth() + 1,
  };
}
