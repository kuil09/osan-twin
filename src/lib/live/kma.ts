import { cached } from "@/lib/live/cache";
import { kmaKey } from "@/lib/live/keys";
import { busProxyBase, dataProxyBase } from "@/lib/live/proxy";
import { fetchJson } from "@/lib/live/sanitize";

const NX = "62";
const NY = "118";
const KMA_BASE = "https://apihub.kma.go.kr/api/typ02/openApi/VilageFcstInfoService_2.0";

type NcstItem = { category?: string; obsrValue?: string; baseDate?: string; baseTime?: string };
type FcstItem = { category?: string; fcstValue?: string; fcstDate?: string; fcstTime?: string };

export type KmaWeather = {
  observed_at: string;
  temp_c: number;
  humidity: number | null;
  wind_ms: number | null;
  rain_mm: number | null;
  rain_text: string;
  pty: number;
  sky: number | null;
  label: string;
  hourly: Array<{ time: string; validAt: string; temp_c: number | null; label: string; pop: number | null }>;
  days: Array<{ date: string; name: string; tmn: number | null; tmx: number | null; pop: number | null }>;
};

type WeatherSource = { relay: string; apiKey: string };

function asList<T>(value: T | T[] | null | undefined): T[] {
  if (!value) return [];
  return Array.isArray(value) ? value : [value];
}

function num(value: string | undefined) {
  if (value == null || !String(value).trim() || value === "-") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function kstParts(at = new Date()) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Seoul",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(at)
      .map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}${parts.month}${parts.day}`,
    hour: Number(parts.hour),
    minute: Number(parts.minute),
  };
}

function shiftHour(date: string, hour: number, delta: number) {
  const stamp = Date.UTC(Number(date.slice(0, 4)), Number(date.slice(4, 6)) - 1, Number(date.slice(6, 8)), hour + delta);
  const shifted = new Date(stamp);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, "0");
  const d = String(shifted.getUTCDate()).padStart(2, "0");
  return { date: `${y}${m}${d}`, hour: shifted.getUTCHours() };
}

function ptyLabel(pty: number) {
  if (pty === 1) return "비";
  if (pty === 2) return "비/눈";
  if (pty === 3) return "눈";
  if (pty === 4) return "소나기";
  if (pty === 5) return "빗방울";
  if (pty === 6) return "빗방울/눈날림";
  if (pty === 7) return "눈날림";
  return "";
}

function skyLabel(sky: number | null) {
  if (sky === 1) return "맑음";
  if (sky === 3) return "구름많음";
  if (sky === 4) return "흐림";
  return "";
}

export function kmaSkyCode(pty: number, sky: number | null) {
  if (pty === 1 || pty === 5) return 61;
  if (pty === 2 || pty === 6) return 67;
  if (pty === 3 || pty === 7) return 71;
  if (pty === 4) return 80;
  if (sky === 4) return 3;
  if (sky === 3) return 2;
  return sky === 1 ? 0 : null;
}

function labelFor(pty: number, sky: number | null) {
  return ptyLabel(pty) || skyLabel(sky);
}

function directUrl(path: string, apiKey: string, baseDate: string, baseTime: string, rows: string) {
  return (
    `${KMA_BASE}/${path}?` +
    new URLSearchParams({
      authKey: apiKey,
      pageNo: "1",
      numOfRows: rows,
      dataType: "JSON",
      base_date: baseDate,
      base_time: baseTime,
      nx: NX,
      ny: NY,
    }).toString()
  );
}

async function readItems<T>(url: string) {
  const payload = await fetchJson<{
    response?: { header?: { resultCode?: string }; body?: { items?: { item?: T | T[] } } };
  }>(url, 6_500); // Leave room for the sequential weather fallback within the 20s client timeout.
  if (payload.response?.header?.resultCode && payload.response.header.resultCode !== "00") {
    throw new Error(payload.response.header.resultCode);
  }
  const items = asList(payload.response?.body?.items?.item);
  if (!items.length) throw new Error("기상청 항목이 없습니다");
  return items;
}

async function loadNcst({apiKey,relay}:WeatherSource) {
  if (relay) return readItems<NcstItem>(relay + "/kma/ncst");
  const now = kstParts();
  const base = now.minute < 40 ? shiftHour(now.date, now.hour, -1) : { date: now.date, hour: now.hour };
  return readItems<NcstItem>(directUrl("getUltraSrtNcst", apiKey, base.date, `${String(base.hour).padStart(2, "0")}00`, "30"));
}

async function loadUltra({apiKey,relay}:WeatherSource) {
  if (relay) return readItems<FcstItem>(relay + "/kma/ultrafcst");
  const now = kstParts();
  const base = now.minute < 45 ? shiftHour(now.date, now.hour, -1) : { date: now.date, hour: now.hour };
  return readItems<FcstItem>(directUrl("getUltraSrtFcst", apiKey, base.date, `${String(base.hour).padStart(2, "0")}30`, "200"));
}

async function loadVilage({apiKey,relay}:WeatherSource) {
  if (relay) return readItems<FcstItem>(relay + "/kma/vilage");
  const now = kstParts();
  const slots = [2, 5, 8, 11, 14, 17, 20, 23];
  let date = now.date;
  let hour = [...slots].reverse().find((slot) => slot < now.hour || (slot === now.hour && now.minute >= 10));
  if (hour == null) {
    const prev = shiftHour(now.date, 0, -1);
    date = prev.date;
    hour = 23;
  }
  return readItems<FcstItem>(directUrl("getVilageFcst", apiKey, date, `${String(hour).padStart(2, "0")}00`, "1000"));
}

function groupForecast(items: FcstItem[]) {
  const grouped = new Map<string, Record<string, string>>();
  for (const item of items) {
    const key = `${item.fcstDate ?? ""}${item.fcstTime ?? ""}`;
    const row = grouped.get(key) ?? {};
    if (item.category) row[item.category] = item.fcstValue ?? "";
    grouped.set(key, row);
  }
  return [...grouped.entries()].sort(([a], [b]) => a.localeCompare(b));
}

function dayName(date: string, today: string, tomorrow: string) {
  if (date === today) return "오늘";
  if (date === tomorrow) return "내일";
  return date;
}

function rainText(value: string | undefined) {
  if (!value) return "—";
  if (value === "강수없음") return "없음";
  const amount = num(value);
  if (amount != null) return `${amount} mm`;
  return value;
}

// KST and UTC differ by a multiple of three hours. Keep cache deadlines
// aligned to the same release slots as relay/src/kma.ts, even if a request
// starts just before publication and finishes just after it.
export function nextKmaIssue(feed:"ncst"|"ultra"|"vilage", now=Date.now()) {
  const interval=(feed==="vilage"?180:60)*60_000;
  const offset=(feed==="ncst"?40:feed==="ultra"?45:130)*60_000;
  return now-((now-offset)%interval+interval)%interval+interval;
}

export async function getKmaWeather(host=""): Promise<KmaWeather> {
  const configured = dataProxyBase();
  const apiKey = configured ? "" : kmaKey();
  // A request host can only select the known production relay. Never
  // construct an upstream URL from a Host or X-Forwarded-Host value.
  const relay = apiKey ? "" : configured || (host && busProxyBase(host));
  if (!apiKey && !relay) throw new Error("기상청 연결이 없습니다");
  const source={apiKey, relay};
  const [observation, short, daily] = await Promise.allSettled([
    cached("kma-ncst", 10 * 60_000, () => loadNcst(source), nextKmaIssue("ncst")),
    cached("kma-ultra", 10 * 60_000, () => loadUltra(source), nextKmaIssue("ultra")),
    cached("kma-vilage", 30 * 60_000, () => loadVilage(source), nextKmaIssue("vilage")),
  ]);
  // A forecast outage cannot erase observed rain or snow.
  if (observation.status==="rejected") throw observation.reason;
  const ncst = observation.value;
  const ultra = short.status==="fulfilled" ? short.value : [];
  const vilage = daily.status==="fulfilled" ? daily.value : [];
  const obs = Object.fromEntries(ncst.map((item) => [item.category ?? "", item.obsrValue ?? ""]));
  const temp = num(obs.T1H);
  if (temp == null) throw new Error("기상청 기온이 없습니다");
  const pty = num(obs.PTY) ?? 0;
  const now = kstParts();
  const nowKey = `${now.date}${String(now.hour).padStart(2, "0")}00`;
  const hourlyRows = groupForecast(ultra);
  const end = shiftHour(now.date,now.hour,6);
  const endKey = end.date + String(end.hour).padStart(2,"0") + "00";
  const upcoming = hourlyRows.filter(([key]) => /^\d{8}([01]\d|2[0-3])00$/.test(key) && key >= nowKey && key <= endKey);
  const next = shiftHour(now.date,now.hour,1);
  const skyRow = upcoming.find(([key]) => key <= next.date + String(next.hour).padStart(2,"0") + "00");
  const sky = num(skyRow?.[1].SKY) ?? null;
  const rain = num(obs.RN1);
  const today = now.date;
  const tomorrowDate = shiftHour(today, 12, 24).date;
  const villageRows = groupForecast(vilage);
  const days = [today, tomorrowDate].map((date) => {
    const rows = villageRows.filter(([key]) => key.startsWith(date)).map(([, row]) => row);
    // TMP often covers only the remaining hours. It cannot supply daily extrema.
    const pops = rows.map((row) => num(row.POP)).filter((value): value is number => value != null && value >= 0 && value <= 100);
    const tmn = rows.map((row) => num(row.TMN)).find((value) => value != null) ?? null;
    const tmx = rows.map((row) => num(row.TMX)).find((value) => value != null) ?? null;
    return {
      date,
      name: dayName(date, today, tomorrowDate),
      tmn,
      tmx,
      pop: pops.length ? Math.max(...pops) : null,
    };
  });
  const baseDate = ncst[0]?.baseDate;
  const baseTime = ncst[0]?.baseTime;
  if (!baseDate || !baseTime || !/^\d{8}([01]\d|2[0-3])00$/.test(baseDate+baseTime)) {
    throw new Error("기상청 실황 시각이 없습니다");
  }
  const observed = `${baseDate.slice(0, 4)}-${baseDate.slice(4, 6)}-${baseDate.slice(6, 8)}T${baseTime.slice(0, 2)}:00:00+09:00`;
  const stamp = Date.parse(observed);
  const age = Date.now()-stamp;
  if (!Number.isFinite(stamp) || age<0 || age>=2*3600_000 ||
      kstParts(new Date(stamp)).date!==baseDate ||
      (now.date!==baseDate && (now.hour!==0 || now.minute>=40))) {
    throw new Error("최근 기상청 실황이 없습니다");
  }
  return {
    observed_at: observed,
    temp_c: temp,
    humidity: num(obs.REH),
    wind_ms: num(obs.WSD),
    rain_mm: rain,
    rain_text: rainText(obs.RN1),
    pty,
    sky,
    label: labelFor(pty, sky),
    hourly: upcoming.slice(0, 6).map(([key, row]) => {
      const hourPty = num(row.PTY) ?? 0;
      const hourSky = num(row.SKY);
      return {
        time: `${key.slice(8, 10)}:${key.slice(10, 12)}`,
        validAt: `${key.slice(0,4)}-${key.slice(4,6)}-${key.slice(6,8)}T${key.slice(8,10)}:00+09:00`,
        temp_c: num(row.T1H),
        label: labelFor(hourPty, hourSky),
        pop: num(row.POP),
      };
    }),
    days: days.filter(d => d.tmn != null || d.tmx != null || d.pop != null),
  };
}
