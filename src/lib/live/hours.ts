export type HoursMap = Record<string, string | null | undefined>;

export type OpenState = {
  open: boolean | null;
  closingSoon: boolean;
  closesAt: string | null;
};

type SeoulParts = { date: string; day: string; minute: number; weekday: string; dayOfMonth: number };

function seoulParts(at: Date, holidays: Set<string>): SeoulParts {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
      weekday: "short",
    })
      .formatToParts(at)
      .map((part) => [part.type, part.value]),
  );
  const date = `${parts.year}-${parts.month}-${parts.day}`;
  const weekdayIndex = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].indexOf(parts.weekday);
  return {
    date,
    day: holidays.has(date) ? "holiday" : String(weekdayIndex + 1),
    minute: Number(parts.hour) * 60 + Number(parts.minute),
    weekday: parts.weekday,
    dayOfMonth: Number(parts.day),
  };
}

function parseSpan(value: string | null | undefined) {
  if (!value) return null;
  const [start, end] = value.split("-");
  if (!start || !end || start.length < 4 || end.length < 4) return null;
  return {
    start: Number(start.slice(0, 2)) * 60 + Number(start.slice(2, 4)),
    end: Number(end.slice(0, 2)) * 60 + Number(end.slice(2, 4)),
  };
}

function clock(minute: number) {
  const wrapped = ((minute % 1440) + 1440) % 1440;
  return `${String(Math.floor(wrapped / 60)).padStart(2, "0")}:${String(wrapped % 60).padStart(2, "0")}`;
}

export function openState(hours: HoursMap, holidays: Set<string>, at = new Date()): OpenState {
  if (!Object.values(hours).some(Boolean)) return { open: null, closingSoon: false, closesAt: null };
  const today = seoulParts(at, holidays);
  const yesterday = seoulParts(new Date(at.getTime() - 86400000), holidays);
  const current = parseSpan(hours[today.day]);
  const previous = parseSpan(hours[yesterday.day]);

  let closesAtMinute: number | null = null;
  let open = false;
  if (current) {
    const allDay = (current.start === 0 && current.end === 0) || (current.start === 0 && current.end >= 1440);
    if (allDay) {
      open = true;
      closesAtMinute = null;
    } else if (current.start < current.end && today.minute >= current.start && today.minute < current.end) {
      open = true;
      closesAtMinute = current.end;
    } else if (current.start > current.end && today.minute >= current.start) {
      open = true;
      closesAtMinute = current.end + 1440;
    }
  }
  if (!open && previous && previous.start > previous.end && today.minute < previous.end) {
    open = true;
    closesAtMinute = previous.end;
  }
  if (!open) return { open: false, closingSoon: false, closesAt: null };
  if (closesAtMinute == null) return { open: true, closingSoon: false, closesAt: null };
  const remaining = closesAtMinute - today.minute;
  return {
    open: true,
    closingSoon: remaining > 0 && remaining <= 30,
    closesAt: clock(closesAtMinute),
  };
}

export function restaurantState(schedule: { hours: HoursMap; breaks?: HoursMap }, holidays: Set<string>, at = new Date()): OpenState {
  const today = seoulParts(at, holidays);
  const unknown = { open: null, closingSoon: false, closesAt: null };
  if (schedule.hours[today.day] === undefined) return unknown;
  const state = openState(schedule.hours, holidays, at);
  const pause = parseSpan(schedule.breaks?.[today.day]);
  if (!state.open || !pause || today.minute >= pause.end) return state;
  if (today.minute >= pause.start) return { open: false, closingSoon: false, closesAt: null };
  return { open: true, closingSoon: pause.start - today.minute <= 30, closesAt: clock(pause.start) };
}

function nthWeekday(dayOfMonth: number) {
  return Math.ceil(dayOfMonth / 7);
}

export function libraryOpenState(
  hours: { weekday?: string; saturday?: string; closed?: string } | null | undefined,
  holidays: Set<string>,
  at = new Date(),
): OpenState {
  if (!hours?.weekday && !hours?.saturday) return { open: null, closingSoon: false, closesAt: null };
  const today = seoulParts(at, holidays);
  const closed = hours.closed ?? "";
  if (holidays.has(today.date) || today.weekday === "Sun") return { open: false, closingSoon: false, closesAt: null };
  if (today.weekday === "Mon") {
    const nth = nthWeekday(today.dayOfMonth);
    if (closed.includes("첫째 주 월") && nth === 1) return { open: false, closingSoon: false, closesAt: null };
    if (closed.includes("둘째 주 월") && nth === 2) return { open: false, closingSoon: false, closesAt: null };
    if (closed.includes("셋째 주 월") && nth === 3) return { open: false, closingSoon: false, closesAt: null };
    if (closed.includes("넷째 주 월") && nth === 4) return { open: false, closingSoon: false, closesAt: null };
  }
  const span = today.weekday === "Sat" ? hours.saturday : hours.weekday;
  if (!span) return { open: false, closingSoon: false, closesAt: null };
  const match = span.match(/(\d{1,2}):(\d{2})\s*[~-]\s*(\d{1,2}):(\d{2})/);
  if (!match) return { open: null, closingSoon: false, closesAt: null };
  const start = Number(match[1]) * 60 + Number(match[2]);
  const end = Number(match[3]) * 60 + Number(match[4]);
  const open = today.minute >= start && today.minute < end;
  if (!open) return { open: false, closingSoon: false, closesAt: null };
  const remaining = end - today.minute;
  return { open: true, closingSoon: remaining <= 30, closesAt: clock(end) };
}
