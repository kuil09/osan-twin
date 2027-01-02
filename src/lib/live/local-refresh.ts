import { createHash } from "node:crypto";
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
const REQUEST_MS = 9_000;
// Bound dispatch before the 40 s recovery threshold, even if a visitor's
// function was suspended while reserving a group or reading the last result.
const BATCH_WINDOW_MS = 25_000;
const ROUNDS = 12;
export const calendarCapacity = BATCH * ROUNDS;
type Progress = { day:string; round:number; checked:number; successful:number; timedOut?:number };
type Health = { status: "ok" | "failed" | "denied"; titles: number; checked_at: string };
type Refresh = {
  version: typeof VERSION;
  refreshed_at: string;
  sources: Record<string, Health>;
  items: Notice[];
  turn: number;
  progress?: Progress;
  results?: Record<string,boolean|"timeout">;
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
}).sort((a,b)=>a.code<b.code?-1:a.code>b.code?1:0);
// A same-day deploy may change file order without changing school identity.
// If the roster itself changes, resume on the next Seoul day.
export const calendarRoster = createHash("sha256").update(schools.map(s=>s.code).join(",")).digest("hex");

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

async function readSchedule(school: CalendarSchool, from: string, to: string, key: string, deadline:number, signal:AbortSignal, sent:()=>void) {
  const url = new URL(scheduleEndpoint);
  url.search = new URLSearchParams({
    Type: "json", KEY: key, ATPT_OFCDC_SC_CODE: "J10", SD_SCHUL_CODE: school.code, pSize: "1000",
    AA_FROM_YMD: from.replaceAll("-", ""), AA_TO_YMD: to.replaceAll("-", ""),
  }).toString();
  return providerJson<ScheduleReply>("neis", "SchoolSchedule", url, {
    cache: "no-store", redirect: "error", signal,
  }, undefined, {deadline,sent});
}

export async function collectNotices(previous: Refresh | undefined, now: Date, round?:number, deadline=Infinity): Promise<Refresh> {
  const checked = now.toISOString();
  const from = seoulToday(now);
  const to = shiftSeoulDate(from, 30);
  const old = usable(previous, +now) ? previous : undefined;
  // A KST day has twelve fixed, disjoint groups. Rotate the first group
  // each day so a provider outage never favours the same schools.
  const turn = round===undefined ? (old ? old.turn + 1 : Math.floor(+now / TTL))
    : Math.floor(Date.parse(from)/86400000) + round - 1;
  const state: Refresh = { version: VERSION, refreshed_at: checked, sources: {}, items: [], turn };
  const key = apiKey();
  if (!key) return state;
  const file = await readIncoming<{ items: Reviewed[] }>("local_events.json");
  if (Date.now()>=deadline) throw Error("Calendar deadline");
  const reviewed = [...(file?.items ?? []), ...manualNotices];
  const selected = Array.from({ length: BATCH }, (_, i) => schools[(turn * BATCH + i) % schools.length]);
  const rows: Notice[] = [];
  const replace = new Set<string>();
  const results:Record<string,boolean|"timeout"> = {};
  if (round!==undefined && old?.progress?.day===from && old.progress.round<round) {
    for (const {code} of schools) {
      const outcome = old.results?.[code];
      if (typeof outcome==="boolean" || outcome==="timeout") results[code]=outcome;
    }
  }
  let denied = false;
  await Promise.all(selected.map(async school => {
    // The standard school API budget includes SQL admission, TLS and body
    // transfer. Background work never stalls the public calendar response.
    const signal=AbortSignal.timeout(Math.max(1,Math.min(REQUEST_MS,deadline-Date.now())));
    try {
      const data = await readSchedule(school, from, to, key, deadline, signal, ()=>{ results[school.code]=false; });
      const items = scheduleNotices(data, school, checked, from, to, reviewed);
      results[school.code]=true;
      state.sources[school.code] = { status: "ok", titles: items.length, checked_at: checked };
      // A complete empty response also withdraws that school's old events.
      replace.add(school.name);
      rows.push(...items);
    } catch (error) {
      if (signal.aborted && results[school.code]===false) results[school.code]="timeout";
      const restricted = error instanceof ProviderFailure && error.reason === "denied";
      if (restricted) denied = true;
      state.sources[school.code] = {
        status: restricted ? "denied" : "failed", titles: 0, checked_at: checked,
      };
    }
  }));
  if (round!==undefined) {
    state.results = results;
    state.progress = {day:from, round, checked:Object.keys(results).length,
      successful:Object.values(results).filter(v=>v===true).length};
    const timedOut=Object.values(results).filter(v=>v==="timeout").length;
    if (timedOut) state.progress.timedOut=timedOut;
  }
  if (denied) return state;
  const retained = active(old, now).filter(row => !replace.has(row.place ?? ""));
  state.items = currentNotices([...rows, ...retained], from).sort((a, b) => a.id.localeCompare(b.id));
  return state;
}

// No secret, user location or query data enters the shared cache key.
// A separate version and DB id prevent the old board cache from resurfacing.
const shared = unstable_cache(async () => collectNotices(memory.osanNoticeState, new Date()),
  [VERSION], { revalidate: TTL / 1000 });

function nextRead(state: Refresh) {
  const previous = Date.parse(state.refreshed_at);
  if (state.progress?.round===ROUNDS)
    return Date.parse(state.progress.day+"T00:00:00+09:00")+86400000;
  const afterSweep = Date.parse(seoulToday(new Date(previous))+"T06:03:00+09:00");
  return Math.min(previous+TTL, afterSweep>previous ? afterSweep : Infinity);
}

async function readSnapshot() {
  const rows = await sql<{ payload: string }>("select payload from local_refresh where id = $1", [VERSION]);
  if (!rows[0]?.payload) return;
  const saved = JSON.parse(rows[0].payload) as Refresh;
  if (!usable(saved, Date.now()) || !Array.isArray(saved.items) || !Number.isSafeInteger(saved.turn)) return;
  return {...saved, items: active(saved,new Date())};
}

async function loadSnapshot() {
  const saved=await readSnapshot();
  if (!saved) return false;
  memory.osanNoticeState = saved;
  const next = nextRead(saved);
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

// Reserve four of today's 48 calendar requests before network I/O. A lost
// worker spends its own group, never the rest of the day. Regular visitors
// still wait two hours between groups. Only the authenticated morning job
// can advance sooner, after the previous group has finished publishing.
async function claim(day:string, sweep:boolean) {
  if (schools.length!==calendarCapacity || new Set(schools.map(s=>s.code)).size!==calendarCapacity)
    throw Error("Unexpected school roster");
  const deadline = Date.now()+BATCH_WINDOW_MS;
  const [record] = await sql<{round:number}>(`insert into local_refresh as lease (id,payload,updated_at)
    select 'neis-calendar-lease-v1',jsonb_build_object('day',$1::text,'round',1,'busy',true,'roster',$4::text)::text,now()
     where (now() at time zone 'Asia/Seoul')::date=$1::text::date
    on conflict (id) do update set updated_at=now(),
       payload=jsonb_build_object('day',$1::text,'busy',true,'roster',$4::text,'round',
         case when lease.payload::jsonb->>'day'=$1::text then (lease.payload::jsonb->>'round')::int+1 else 1 end)::text
    where (lease.updated_at<=now()-interval '2 hours' or ($2::boolean and
           (lease.payload::jsonb->>'busy'='false' or lease.updated_at<=now()-interval '40 seconds')))
      and (lease.payload::jsonb->>'day' is null or lease.payload::jsonb->>'day'<$1::text or
           (lease.payload::jsonb->>'day'=$1::text and lease.payload::jsonb->>'roster'=$4::text and (lease.payload::jsonb->>'round')::int between 1 and $3::int-1))
    returning (payload::jsonb->>'round')::int as round`,[day,sweep,ROUNDS,calendarRoster]);
  return record && {round:record.round,deadline};
}

async function publishBatch(day:string,round:number,stop=Infinity) {
  // Reload after claiming. A stale in-memory copy must never discard another
  // instance's successful updates, even if the two requests arrived together.
  const deadline = Math.min(stop, Date.parse(day+"T00:00:00+09:00")+86400000);
  if (Date.now()>=deadline) return false;
  const previous = await readSnapshot();
  const now = new Date();
  if (+now>=deadline || seoulToday(now)!==day) return false;
  const next = await collectNotices(previous, now, round, deadline);
  const [saved] = await sql(`with owner as (
      update local_refresh set payload=jsonb_set(payload::jsonb,'{busy}','false')::text
       where id='neis-calendar-lease-v1' and payload::jsonb->>'day'=$3::text
         and (payload::jsonb->>'round')::int=$4::int and payload::jsonb->>'busy'='true'
         and (now() at time zone 'Asia/Seoul')::date=$3::text::date returning id
    ) insert into local_refresh as current (id,payload,updated_at) select $1,$2,now() from owner
    on conflict (id) do update set payload=excluded.payload,updated_at=now() returning id`,
    [VERSION, JSON.stringify(next), day, round]);
  if (!saved) return false;
  memory.osanNoticeState = next;
  memory.osanNextNoticeCheck = nextRead(next);
  delete memory.osanLeaseMisses;
  return !Object.values(next.sources).some(v=>v.status==="denied");
}

// Reuse the calendar lease and NEIS budget. Stop on a provider hold, a new
// day, a lost reservation or the overall deadline. Never refetch a group.
export async function sweepCalendar(day:string) {
  if (!apiKey() || !process.env.DATABASE_URL?.trim()) return;
  const stop = Math.min(Date.now()+120_000,Date.parse(day+"T00:00:00+09:00")+86400000);
  const delay = (ms:number) => new Promise(resolve=>setTimeout(resolve,ms));
  let claims=0, busyDelay=1500;
  while (claims<ROUNDS) {
    const now = Date.now();
    // Credential/quota holds apply provider-wide and are never retried here.
    // A 503 or timeout pauses only this service. Wait before reserving the
    // next untouched group, without re-sending even one failed school.
    if (now+REQUEST_MS>=stop || seoulToday()!==day || blockedUntil("neis")>now) return;
    const pause = blockedUntil("neis","SchoolSchedule")-now;
    if (pause>0) {
      if (pause>30_000 || now+pause+REQUEST_MS>=stop) return;
      await delay(pause);
      continue;
    }
    const lease = await claim(day,true);
    if (Date.now()>=stop) return;
    if (!lease) {
      // The public writer can finish between the rejected claim and this
      // read. Inspect the actual remaining work, independent of wait count.
      const [state] = await sql<{busy:boolean;round:number}>(`select
         (payload::jsonb->>'busy')::boolean as busy,(payload::jsonb->>'round')::int as round
         from local_refresh where id='neis-calendar-lease-v1'
         and payload::jsonb->>'day'=$1::text and payload::jsonb->>'roster'=$2::text`,[day,calendarRoster]);
      if (!state || !Number.isInteger(state.round) || state.round<1 || state.round>ROUNDS) return;
      if (state.busy) {
        if (Date.now()+busyDelay+REQUEST_MS>=stop) return;
        await delay(busyDelay);
        busyDelay=Math.min(8000,busyDelay*2);
      } else if (state.round===ROUNDS) return;
      continue;
    }
    claims++;
    busyDelay=1500;
    if (!await publishBatch(day,lease.round,Math.min(stop,lease.deadline)) || lease.round===ROUNDS) return;
  }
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
  const day = seoulToday();
  const lease = await claim(day,false);
  if (!lease) return deferLeaseRetry();
  if (!await publishBatch(day,lease.round,lease.deadline)) memory.osanNextNoticeCheck = Date.now()+TTL;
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
