import { DAY_MS, seoulDay } from "../service-day";

export const librarySource = "https://www.osanlibrary.go.kr/intro/menu/10016/contents/40027/contents.do";

// Main collections (children's room at 햇살마루), not separate study rooms.
// https://www.osanlibrary.go.kr/jungang/menu/10120/contents/40038/contents.do
const firstAndThird = new Set(["중앙도서관", "꿈두레도서관", "초평도서관", "햇살마루도서관", "고현초꿈키움도서관"]);
const secondAndFourth = new Set(["소리울도서관", "청학도서관", "양산도서관", "무지개도서관", "쌍용예가도서관"]);
const small = new Set(["고현초꿈키움도서관", "무지개도서관", "쌍용예가도서관"]);
const festival = (name: string) => /^(설날|추석)( 전날| 다음 날)?$/.test(name);
const branchName = (name: string) => name.replace(/\s+/g, "").replace(/^오산시/, "");

export function isCityLibrary(name: string) {
  return firstAndThird.has(branchName(name)) || secondAndFourth.has(branchName(name));
}

export function libraryBreak(name: string) {
  return small.has(branchName(name)) ? "1200-1300" : undefined;
}

// Branch posters in municipal-libraries.json, not the site's older catalog.
// Stop promoting the sign-up before the first session, even if the post remains.
const winterClasses: Record<string, { published:string; first:string; start:string; program:string }> = {
  소리울도서관: {
    published:"2026-12-28", first:"2027-01-19", start:"2027년 1월 4일 10시",
    program:"1월 19일~2월 11일 · 2027년 초등 2~6학년 대상 3개 반. 수강료는 무료이고 재료비는 8천~3만원이에요.",
  },
  꿈두레도서관: {
    published:"2026-12-29", first:"2027-01-20", start:"2027년 1월 5일 10시",
    program:"1월 20일~2월 19일 · 예비 초등 1~5학년 대상 4개 반. 수강료는 무료이고 재료비나 교구 대여비는 1만~2만원이에요.",
  },
  청학도서관: {
    published:"2026-12-28", first:"2027-01-12", start:"2026년 12월 29일 10시",
    program:"1월 12일~2월 2일 · 2026년 기준 초등 1~4학년 대상 2개 반. 재료비는 드로잉 1만원, 과학 2만 2천원이에요.",
  },
  초평도서관: {
    published:"2026-12-28", first:"2027-01-12", start:"2026년 12월 29일 10시",
    program:"1월 12일~2월 4일 · 2026년 기준 초등 1~4학년 대상 2개 반. 재료비 또는 교구 대여비는 반별 1만 5천원이에요.",
  },
};

export function libraryClass(name: string, today: string) {
  const item = winterClasses[branchName(name)];
  return item && today >= item.published && today < item.first ? item : undefined;
}

export function libraryNotes(name: string, at: Date): string[] {
  const branch = branchName(name);
  if (!isCityLibrary(branch)) return [];
  const { date, weekday, holiday } = seoulDay(at);
  const hours = libraryDay(branch, at);
  const notes = [firstAndThird.has(branch) ? "첫째·셋째 월요일 정기휴관" : "둘째·넷째 월요일 정기휴관"];
  if (date === "2026-12-31") notes.push("종무식으로 18시에 운영을 마쳐요.");
  if (!hours || small.has(branch)) return notes;
  // The Soriul instrument desk has a separate notice (postIdx=564394).
  if (branch === "소리울도서관") {
    if (date === "2026-12-31") notes.push("악기 대여·연장·연체 반납 처리는 쉬어요.");
    if (date === "2027-01-02" || date === "2027-01-03") notes.push("악기는 새로 빌릴 수 없어요. 연장과 연체 반납 처리는 가능해요.");
  }
  if (branch === "햇살마루도서관") notes.push("디지털자료실 09:00~18:00");
  if (["중앙도서관","꿈두레도서관","양산도서관","초평도서관"].includes(branch)) {
    const start = weekday >= 6 || holiday ? "09:00" : "08:00";
    const end = holiday || date === "2026-12-31" || (weekday >= 6 && branch !== "중앙도서관") ? "18:00" : "22:00";
    notes.push("열람실 " + start + "~" + end);
  }
  return notes;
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
  if (small.has(branch)) {
    // Small-library profiles specify weekends, but no general public holiday schedule.
    if (holiday) return undefined;
    return branch === "무지개도서관" && weekday >= 6 ? "1000-1800" : "0900-1800";
  }
  // https://www.osanlibrary.go.kr/jungang/bbs/20001/bbsPostDetail.do?postIdx=568181
  if (date === "2026-12-31" || weekday >= 6 || holiday) return "0900-1800";
  return branch === "햇살마루도서관" ? "0900-2000" : "0900-2200";
}
