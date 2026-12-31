import type { CalendarView } from "./event-calendar";

// Keep only the public tab in a link. Dates, household filters and the
// selected article live in the current tab's navigation stack.
export function calendarHash(view:CalendarView) {
  return view==="month" ? "#calendar" : "#calendar/"+view;
}
export function calendarView(hash:string):CalendarView | undefined {
  if (hash==="#calendar") return "month";
  if (hash==="#calendar/periods") return "periods";
  if (hash==="#calendar/notices") return "notices";
}
