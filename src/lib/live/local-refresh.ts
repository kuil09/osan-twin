import { unstable_cache } from "next/cache";
import { blockedUntil, ProviderFailure, providerJson, providerKey } from "./provider-request";
import { sql } from "@/lib/db";
import { homeDistrict } from "@/lib/home-candidate";
import { readIncoming, seoulToday, shiftSeoulDate } from "@/lib/incoming";
import { civicPlaces } from "@/lib/map/civic-places";
import { mealSchools } from "@/lib/school-meals";
import {
  currentNotices, isSchoolSchedule, manualNotices, scheduleEndpoint, scheduleNotices,
  type CalendarSchool, type Notice, type Reviewed, type ScheduleReply,
} from "./notice-feed";

const TTL = 2 * 60 * 60 * 1000;
const MAX_AGE = 48 * 60 * 60 * 1000;
const VERSION = "neis-school-calendar-v1";
const BATCH = 4;
type Health = { status: "ok" | "failed" | "denied"; titles: number; checked_at: string };
type Refresh = {
  version: typeof VERSION;
  refreshed_at: string;
  sources: Record<string, Health>;
  items: Notice[];
  turn: number;
};
const memory = globalThis as unknown as {
  osanNoticeRead?: { result: Promise<boolean>; ready: Promise<void> };
  osanNoticeState?: Refresh;
  osanNoticeJob?: Promise<void>;
  osanNextNoticeCheck?: number;
  osanLeaseMisses?: number;
};

const schools: CalendarSchool[] = mealSchools.flatMap(({ code, name }) => {
  const location = civicPlaces.find(([kind, label]) => kind === "school" && label.split(" · ").includes(name));
  if (!location) return [];
  const [, , , lon, lat] = location;
  return [{ code, name, lon, lat, dong: homeDistrict(lon, lat) }];
});

function apiKey() {
  return providerKey(process.env.NEIS_API_KEY);
}

function usable(state: Refresh | undefined, now: number) {
  if (state?.version !== VERSION) return false;
  const age = now - Date.parse(state.refreshed_at);
  return age >= 0 && age < MAX_AGE;
}

function active(state: Refresh | undefined, now: Date) {
  if (!state || !usable(state, +now)) return [];
  return currentNotices(state.items.filter(row => {
    const age = +now - Date.parse(row.checked_at);
    return isSchoolSchedule(row) && age >= 0 && age < MAX_AGE &&
      schools.some(s => row.place === s.name && row.id.startsWith(`neis-${s.code}-`));
  }), seoulToday(now));
}

export function refreshedNotices() {
  return apiKey() ? active(memory.osanNoticeState, new Date()) : [];
}

export function refreshHealth() {
  const saved = memory.osanNoticeState;
  const state = apiKey() && usable(saved, Date.now()) ? saved : undefined;
  return { refreshed_at: state?.refreshed_at ?? null, sources: state?.sources ?? {} };
}

async function readSchedule(school: CalendarSchool, from: string, to: string, key: string) {
  const url = new URL(scheduleEndpoint);
  url.search = new URLSearchParams({
    Type: "json", KEY: key, ATPT_OFCDC_SC_CODE: "J10", SD_SCHUL_CODE: school.code, pSize: "1000",
    AA_FROM_YMD: from.replaceAll("-", ""), AA_TO_YMD: to.replaceAll("-", ""),
  }).toString();
  return providerJson<ScheduleReply>("neis", "SchoolSchedule", url, {
    cache: "no-store", redirect: "error", signal: AbortSignal.timeout(4_000),
  });
}

export async function collectNotices(previous: Refresh | undefined, now: Date): Promise<Refresh> {
  const checked = now.toISOString();
  const from = seoulToday(now);
  const to = shiftSeoulDate(from, 30);
  const old = usable(previous, +now) ? previous : undefined;
  const turn = old ? old.turn + 1 : Math.floor(+now / TTL);
  const state: Refresh = { version: VERSION, refreshed_at: checked, sources: {}, items: [], turn };
  const key = apiKey();
  if (!key) return state;
  const file = await readIncoming<{ items: Reviewed[] }>("local_events.json");
  const reviewed = [...(file?.items ?? []), ...manualNotices];
  const selected = Array.from({ length: BATCH }, (_, i) => schools[(turn * BATCH + i) % schools.length]);
  const rows: Notice[] = [];
  const replace = new Set<string>();
  let denied = false;
  await Promise.all(selected.map(async school => {
    try {
      const data = await readSchedule(school, from, to, key);
      const items = scheduleNotices(data, school, checked, from, to, reviewed);
      state.sources[school.code] = { status: "ok", titles: items.length, checked_at: checked };
      // A complete empty response also withdraws that school's old events.
      replace.add(school.name);
      rows.push(...items);
    } catch (error) {
      const restricted = error instanceof ProviderFailure && error.reason === "denied";
      if (restricted) denied = true;
      state.sources[school.code] = {
        status: restricted ? "denied" : "failed", titles: 0, checked_at: checked,
      };
    }
  }));
  if (denied) return state;
  const retained = active(old, now).filter(row => !replace.has(row.place ?? ""));
  state.items = currentNotices([...rows, ...retained], from).sort((a, b) => a.id.localeCompare(b.id));
  return state;
}

// No secret, user location or query data enters the shared cache key.
// A separate version and DB id prevent the old board cache from resurfacing.
const shared = unstable_cache(async () => collectNotices(memory.osanNoticeState, new Date()),
  [VERSION], { revalidate: TTL / 1000 });

async function loadSnapshot() {
  const rows = await sql<{ payload: string }>("select payload from local_refresh where id = $1", [VERSION]);
  if (!rows[0]?.payload) return false;
  const saved = JSON.parse(rows[0].payload) as Refresh;
  if (!usable(saved, Date.now()) || !Array.isArray(saved.items) || !Number.isSafeInteger(saved.turn)) return false;
  memory.osanNoticeState = { ...saved, items: active(saved, new Date()) };
  const next = Date.parse(saved.refreshed_at) + TTL;
  if (next <= Date.now()) return false;
  memory.osanNextNoticeCheck = next;
  return true;
}

function snapshotRead() {
  if (memory.osanNoticeRead) return memory.osanNoticeRead;
  const result = loadSnapshot();
  const ready = new Promise<void>(resolve => {
    const timer = setTimeout(resolve, 250);
    const done = () => { clearTimeout(timer); resolve(); };
    result.then(done, done);
  });
  memory.osanNoticeRead = { result, ready };
  return memory.osanNoticeRead;
}

export async function prepareLocalNotices() {
  if (!apiKey() || !process.env.DATABASE_URL?.trim() || usable(memory.osanNoticeState, Date.now()) ||
      memory.osanNoticeJob || (memory.osanNextNoticeCheck ?? 0) > Date.now()) return;
  await snapshotRead().ready;
}

function deferLeaseRetry() {
  const minutes = [1, 5, 15, 30];
  const index = memory.osanLeaseMisses ?? 0;
  memory.osanNextNoticeCheck = Date.now() + minutes[index] * 60_000;
  memory.osanLeaseMisses = Math.min(index + 1, minutes.length - 1);
}

async function refresh() {
  if (!process.env.DATABASE_URL?.trim()) {
    const resume = blockedUntil("neis", "SchoolSchedule");
    if (resume > Date.now()) {
      memory.osanNextNoticeCheck = resume;
      return;
    }
    memory.osanNextNoticeCheck = Date.now() + TTL;
    const state = await shared();
    memory.osanNextNoticeCheck = Math.max(Date.now() + 60_000, Date.parse(state.refreshed_at) + TTL);
    memory.osanNoticeState = state;
    return;
  }
  if (await snapshotRead().result) {
    delete memory.osanLeaseMisses;
    return;
  }
  // Do not take the two-hour lease if this instance cannot send a request.
  const resume = blockedUntil("neis", "SchoolSchedule");
  if (resume > Date.now()) {
    memory.osanNextNoticeCheck = Math.min(resume, Date.now() + TTL);
    return;
  }
  // Give the winner a minute to publish. The first follow-up only reads its
  // snapshot, subsequent misses back off without adding any DB statements.
  if (memory.osanLeaseMisses === 1) return deferLeaseRetry();
  const lease = await sql(`insert into local_refresh (id,payload,updated_at) values ('neis-calendar-lease-v1','{}',now())
    on conflict (id) do update set updated_at=now()
    where local_refresh.updated_at <= now()-interval '2 hours' returning id`);
  if (!lease.length) return deferLeaseRetry();
  delete memory.osanLeaseMisses;
  memory.osanNextNoticeCheck = Date.now() + TTL;
  const next = await collectNotices(memory.osanNoticeState, new Date());
  memory.osanNoticeState = next;
  await sql(`insert into local_refresh (id,payload,updated_at) values ($1,$2,now())
    on conflict (id) do update set payload=excluded.payload,updated_at=now()`, [VERSION, JSON.stringify(next)]);
}

export function kickLocalRefresh() {
  if (!apiKey()) return Promise.resolve();
  if (memory.osanNoticeJob) return memory.osanNoticeJob;
  if (!memory.osanNoticeRead && (memory.osanNextNoticeCheck ?? 0) > Date.now()) return Promise.resolve();
  memory.osanNoticeJob = refresh().catch(() => {
    memory.osanNextNoticeCheck = Date.now() + 5 * 60_000;
  }).finally(() => {
    memory.osanNoticeRead = undefined;
    memory.osanNoticeJob = undefined;
  });
  return memory.osanNoticeJob;
}
