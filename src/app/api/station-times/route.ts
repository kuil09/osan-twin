import { DAY_MS, seoulDay } from "@/lib/service-day";
import { days, minutes, stationSchedule } from "@/lib/station-times";

export const dynamic = "force-dynamic";

// Same service-day rules as the passenger board. Keep the actual departure
// date next to the service date for trains running after midnight.
export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const line = params.get("line") ?? "metro";
  const direction = params.get("direction") ?? "up";
  const day = params.get("day") ?? "today";
  if (!["metro", "train"].includes(line) || !["up", "down"].includes(direction) || !["today","tomorrow"].includes(day)) {
    return Response.json({ error: "line은 metro 또는 train, direction은 up 또는 down, day는 today 또는 tomorrow로 선택하세요." }, {status:400});
  }
  const now = Date.now();
  const today = seoulDay(new Date(now));
  const view = stationSchedule(now, line === "train", direction === "up",
    day === "tomorrow" ? { date: today.date, day: "tomorrow" } : null);
  const serviceDate = view.display.date;
  const tomorrow = seoulDay(new Date(now + DAY_MS)).date;
  const after = seoulDay(new Date(Date.parse(serviceDate) + DAY_MS)).date;
  const rows = [...view.spillover, ...view.rows].map(row => {
    const previous = view.spillover.includes(row);
    const date = previous ? today.date : minutes(row.time) >= 1440 ? after : serviceDate;
    return {
      date, time: row.time, destination: row.destination, service: row.service,
      serviceDate: previous ? seoulDay(new Date(now - DAY_MS)).date : serviceDate,
    };
  });
  // Both relative day keys change at Seoul midnight, including in WebMCP's memory cache.
  const validUntil = Date.parse(tomorrow + "T00:00:00+09:00");
  const ttl = Math.min(60, Math.floor((validUntil - now) / 1000) - 1);
  return Response.json({
    station: "오산역", line, direction, serviceDate, type: line === "train" ? "매일" : days[view.day],
    timezone: "Asia/Seoul", realtime: false, asOf: view.table.asOf, validUntil, source: view.table.source, rows,
  }, { headers: { "Cache-Control": ttl > 0 ? `public, max-age=0, s-maxage=${ttl}, must-revalidate` : "no-store" } });
}
