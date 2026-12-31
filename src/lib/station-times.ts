import { DAY_MS, seoulDay } from "@/lib/service-day";
import metro from "@/lib/map/osan-metro.json";
import rail from "@/lib/map/osan-rail.json";

export const days = { weekday: "평일", saturday: "토요일", holiday: "일·공휴일" };
export type Day = keyof typeof days;
export type Selection = { date: string; day: Day | "tomorrow" };

export function minutes(time: string) {
  const [h, m] = time.split(":").map(Number);
  return (h || 24) * 60 + m;
}

export function stationSchedule(now: number, train: boolean, up: boolean, selection: Selection | null) {
  const today = seoulDay(new Date(now));
  const choice = selection?.date === today.date ? selection.day : undefined;
  const tomorrow = choice === "tomorrow";
  const display = tomorrow ? seoulDay(new Date(now + DAY_MS)) : today;
  const day = !train && choice && choice !== "tomorrow" ? choice : display.train;
  const automatic = !tomorrow && (train || !choice);
  const table = train ? rail : metro;
  const departures = (d: Day) => table.rows.filter(row =>
    row.direction === (up ? "up" : "down") && (row.day === "daily" || row.day === d)
  ).sort((a, b) => minutes(a.time) - minutes(b.time));
  const rows = departures(day);
  // Keep remaining spillover departures distinct from today's service count.
  const spillover = today.minute < 60 && automatic
    ? departures(seoulDay(new Date(now - DAY_MS)).train).filter(row => minutes(row.time) >= 1440 + today.minute)
    : [];
  const next = automatic ? spillover[0] ?? rows.find(row => minutes(row.time) >= today.minute) : undefined;
  const firstTomorrow = !next && automatic
    ? departures(seoulDay(new Date(now + DAY_MS)).train)[0] : undefined;
  const featured = next ?? firstTomorrow ?? rows[0];
  const label = spillover.length ? "다음 출발 · 전날 운행분" : firstTomorrow || tomorrow ? "내일 첫차"
    : !next ? "첫차" : minutes(next.time) >= 1440 ? "내일 출발" : "다음 출발";
  return { display, day, table, automatic, tomorrow, rows, spillover, next, featured, label };
}
