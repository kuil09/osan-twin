import { DAY_MS, holidayDates, seoulDay } from "../service-day";

// 오산시 맑음터공원 캠핑장 1박 기본료. 추가 인원 등 현장 요금은 제외.
// https://www.osan.go.kr/camping/contents.do?mId=0302000000
const rates = [
  ["사이트 4인", 20_000, 25_000, 25_000],
  ["카라반 4인", 80_000, 100_000, 120_000],
  ["카라반 6인", 100_000, 110_000, 180_000],
] as const;

export function campingNight(date: string) {
  const arrival = new Date(date + "T00:00:00+09:00");
  if (!Number.isFinite(arrival.getTime())) return null;
  const today = seoulDay(arrival);
  if (today.date !== date) return null;
  const next = seoulDay(new Date(arrival.getTime() + DAY_MS));
  const summer = today.month === 7 || today.month === 8;
  const weekend = today.weekday === 5 || today.weekday === 6;
  // Ordinary Sundays use weekday rates. Avoid quoting a weekday price for
  // dates beyond the holiday calendar when the rate could change.
  const holiday = today.holiday || (next.holiday && "공휴일 전날");
  if (!summer && !weekend && !holiday && !holidayDates.has(date.slice(0, 4) + "-01-01")) return null;
  const band = summer ? 3 : weekend || holiday ? 2 : 1;
  return {
    weekday: today.name,
    label: summer ? "성수기" : holiday || (weekend ? "주말" : "평일"),
    rates: rates.map(row => ({
      facility: row[0], price: row[band], resident: row[band] * 7 / 10,
    })),
  };
}
