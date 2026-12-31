import { DAY_MS, seoulDay } from "../service-day";

export const librarySource = "https://www.osanlibrary.go.kr/intro/menu/10016/contents/40027/contents.do";

// Main collections (children's room at 햇살마루), not separate study rooms.
// https://www.osanlibrary.go.kr/jungang/menu/10120/contents/40038/contents.do
const firstAndThird = new Set(["중앙도서관", "꿈두레도서관", "초평도서관", "햇살마루도서관"]);
const secondAndFourth = new Set(["소리울도서관", "청학도서관", "양산도서관"]);
const festival = (name: string) => /^(설날|추석)( 전날| 다음 날)?$/.test(name);
const branchName = (name: string) => name.replace(/\s+/g, "").replace(/^오산시/, "");

export function isCityLibrary(name: string) {
  return firstAndThird.has(branchName(name)) || secondAndFourth.has(branchName(name));
}

export function libraryDay(name: string, at: Date): string | null | undefined {
  const branch = branchName(name);
  const early = firstAndThird.has(branch);
  if (!early && !secondAndFourth.has(branch)) return undefined;

  const { date, dayOfMonth, weekday, holiday } = seoulDay(at);
  const week = Math.ceil(dayOfMonth / 7);
  if (weekday === 1 && (early ? week === 1 || week === 3 : week === 2 || week === 4)) return null;
  if (date.endsWith("-01-01") || festival(holiday)) return null;

  // Both days of a weekend contiguous with the three-day festival close.
  // New Year's Day does not extend to the weekend.
  if (weekday >= 6) {
    const friday = seoulDay(new Date(at.getTime() + (5 - weekday) * DAY_MS));
    const monday = seoulDay(new Date(at.getTime() + (8 - weekday) * DAY_MS));
    if (festival(friday.holiday) || festival(monday.holiday)) return null;
  }
  // A substitute day can have a separate temporary closure notice.
  if (/^(설날|추석) 대체공휴일$/.test(holiday)) return undefined;
  // All seven branches announced an 18:00 closing for the 2026 year-end ceremony.
  if (date === "2026-12-31" || weekday >= 6 || holiday) return "0900-1800";
  return branch === "햇살마루도서관" ? "0900-2000" : "0900-2200";
}
