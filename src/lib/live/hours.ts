import { DAY_MS, seoulDay } from "../service-day";
import { isCityLibrary, libraryDay } from "../map/libraries";

// A date-only branch review is a Korean civil date. NMC downloads can
// include a UTC offset or Z; both must display on the Korean calendar.
export function hoursBasis(stamp?: string) {
  if (!stamp || !/^\d{4}-\d{2}-\d{2}(?:T.+(?:Z|[+-]\d{2}:\d{2}))?$/.test(stamp)) return "";
  const at = new Date(stamp);
  if (!Number.isFinite(at.getTime())) return "";
  const day = seoulDay(at).date;
  return "운영시간 기준 " + day.replaceAll("-", ".");
}

export type HoursMap = Record<string, string | null | undefined>;
export type Activity = { tone: "open" | "soon" | "later" | "closed" | "unknown"; text: string };
export type OpenState = {
  open: boolean | null;
  closingSoon: boolean;
  closesAt: string | null;
  startsAt?: string;
  phase: "open" | "before" | "pause" | "ended" | "off" | "unknown";
};

function span(value?: string | null) {
  if (!value || !/^([01]\d|2[0-3])[0-5]\d-(([01]\d|2[0-3])[0-5]\d|2400)$/.test(value)) return;
  const start = +value.slice(0,2)*60 + +value.slice(2,4);
  let end = +value.slice(5,7)*60 + +value.slice(7);
  if (start === end && start !== 0) return;
  if (end <= start) end += 1440;
  return { start, end };
}

function clock(minute: number) {
  if (minute === 1440) return "24:00";
  return String(Math.floor(minute / 60) % 24).padStart(2,"0") + ":" + String(minute % 60).padStart(2,"0");
}

export function hourText(value?: string | null) {
  const range = span(value);
  if (!range) return "";
  if (!range.start && range.end === 1440) return "24시간";
  return clock(range.start) + "–" + (range.end > 1440 ? "다음 날 " : "") + clock(range.end);
}

function inactive(phase: Exclude<OpenState["phase"],"open">, startsAt?: string): OpenState {
  return { phase, open: phase === "unknown" ? null : false, closingSoon: false, closesAt: null, startsAt };
}

// Undefined means no published schedule. Only an explicit null denotes a day off.
export function atMinute(minute: number, hours?: string | null, pause?: string | null, previous?: string | null): OpenState {
  const now = span(hours);
  const prior = span(previous);
  const open = (end: number, allDay = false): OpenState => ({
    open: true, closingSoon: !allDay && end - minute <= 30,
    closesAt: allDay ? null : clock(end), phase: "open",
  });
  if (now && minute >= now.start && minute < now.end) {
    const rest = span(pause);
    if (rest && rest.start >= now.start && rest.end < now.end) {
      if (minute < rest.start) return open(rest.start);
      if (minute < rest.end) return inactive("pause", clock(rest.end));
    }
    return open(now.end, now.start === 0 && now.end === 1440);
  }
  if (prior && minute < prior.end - 1440) return open(prior.end - 1440);
  if (!now) return inactive(hours === null ? "off" : "unknown");
  return minute < now.start ? inactive("before", clock(now.start)) : inactive("ended");
}

export function activity(state: OpenState, kind: string): Activity {
  const clinic = kind === "clinic" || kind === "vet" || kind === "clinics";
  const library = kind === "library" || kind === "libraries";
  const verb = clinic ? "진료" : library ? "이용" : "영업";
  switch (state.phase) {
    case "before": return { tone: "later", text: state.startsAt + " " + verb + " 시작" };
    case "pause": return { tone: "later", text: "휴게 중 · " + state.startsAt + " 재개" };
    case "ended": return { tone: "closed", text: "오늘 " + verb + " 종료" };
    case "off": return { tone: "closed", text: clinic ? "오늘 휴진" : library ? "오늘 휴관" : "오늘 휴무" };
    case "open": return {
      tone: state.closingSoon ? "soon" : "open",
      text: state.closesAt ? verb + " " + state.closesAt + "까지" : "24시간 " + verb,
    };
    default: return { tone: "unknown", text: "" };
  }
}

export function openState(hours: HoursMap, at = new Date(), breaks?: HoursMap): OpenState {
  const today = seoulDay(at);
  const yesterday = seoulDay(new Date(at.getTime() - DAY_MS));
  return atMinute(today.minute, hours[today.day], breaks?.[today.day], hours[yesterday.day]);
}

// A missing medical duty slot is not an explicit closure notice.
export function medicalHours(hours: HoursMap): HoursMap {
  return Object.fromEntries(Object.entries(hours).filter(([,v])=>Boolean(v)));
}

type LibraryHours = { weekday?: string; saturday?: string; closed?: string };
export function libraryHours(info?: LibraryHours | null, at = new Date(), name = ""): HoursMap {
  const hours: HoursMap = {};
  const day = seoulDay(at);
  // A dated exception must never be reused for the same weekday next week.
  if (isCityLibrary(name)) return { [day.day]: libraryDay(name, at) };
  if (!info) return hours;
  const spanOf = (s?: string) => s?.replaceAll(":", "").replace(/\s/g,"").replace("~","-");
  for (let i=1;i<=5;i++) hours[i] = spanOf(info.weekday);
  hours[6] = spanOf(info.saturday);
  const closed = info.closed ?? "";
  const nth = ["첫째","둘째","셋째","넷째","다섯째"][Math.floor((day.dayOfMonth - 1)/7)];
  if (day.weekday === 1 && closed.includes(nth+" 주 월")) hours[1] = null;
  if ((day.holiday === "신정" && closed.includes("1월 1일")) ||
    (day.holiday.startsWith("설날") && closed.includes("설 연휴")) ||
    (day.holiday.startsWith("추석") && closed.includes("추석 연휴"))) hours.holiday = null;
  return hours;
}
