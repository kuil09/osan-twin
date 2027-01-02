import { checkPublishers, type PublisherChecks } from "@/lib/live/publisher-check";
import { sql } from "@/lib/db";
import { seoulDay } from "@/lib/service-day";
import { refreshDirectories } from "@/lib/live/daily-directories";
import { refreshBenefits } from "@/lib/live/benefits";
import { calendarCapacity, sweepCalendar } from "@/lib/live/local-refresh";
import { checkMedicalLists } from "@/lib/live/places";
import catalog from "@/lib/osan-catalog.json";
import evidence from "../../../docs/osan-releases.json";
import { inspectReleases } from "../../../scripts/portal-release-core.mjs";

const id = "daily-data-check-v1";
type Portal = Awaited<ReturnType<typeof inspectReleases>>;

// The scheduled check covers schools already read today and the remaining
// groups. A single healthy four-school group does not prove citywide coverage.
async function calendarStatus(day:string) {
  await sweepCalendar(day);
  const [batch] = await sql<{good:boolean}>(`select
    payload::jsonb->'progress'->>'day'=$1::text and
    (payload::jsonb->'progress'->>'checked')::int=$2::int and
    (payload::jsonb->'progress'->>'successful')::int=$2::int as good
    from local_refresh where id='neis-school-calendar-v1'`,[day,calendarCapacity]);
  return Boolean(batch?.good);
}

// The cron service may deliver a request more than once. Claim an entire
// Seoul day before starting any I/O. Killing a job cannot trigger a burst
// of retries. Keep the last completed audit visible even during a new run.
export async function dailyCheck() {
  const startedAt = Date.now();
  const day = seoulDay(new Date(startedAt)).date;
  const [lease] = await sql<{payload:string}>(`insert into local_refresh as prev (id,payload,updated_at)
    select $1, $2, now() where (now() at time zone 'Asia/Seoul')::date = $3::text::date
    on conflict (id) do update
      set payload = (prev.payload::jsonb || excluded.payload::jsonb)::text, updated_at = now()
      where (prev.payload::jsonb->>'day') < $3::text
    returning payload`, [id, JSON.stringify({day,startedAt,finishedAt:0}), day]);
  if (!lease) return { state: "duplicate" as const };

  const prior = JSON.parse(lease.payload) as { successAt?:number; portalSuccessAt?:number; portal?:Portal; publishers?:PublisherChecks };
  const [lists, benefits, calendar, portal, publishers, medical] = await Promise.all([
    refreshDirectories(startedAt).catch(() => ({ jobs:"error", pay:"error", academies:"error" } as const)),
    refreshBenefits(day).catch(()=>"error" as const),
    calendarStatus(day).catch(()=>false),
    inspectReleases(catalog,evidence,day).catch(() => ({
      total:catalog.items.length, attempted:0,
      changes:catalog.items.map(({id})=>({id,kind:"failed",fields:[] as string[]})),
    })),
    checkPublishers(day,prior.publishers).catch(()=>null),
    checkMedicalLists().catch(()=>false),
  ]);
  const directories = {...lists,benefits};
  const changed = portal.changes.filter(row=>row.kind==="changed").length;
  const failed = portal.changes.filter(row=>row.kind==="failed");
  // A failed read does not resolve any changes observed on an earlier day.
  for (const entry of failed) {
    const previous = prior.portal?.changes.find(row=>row.id===entry.id);
    if (previous?.fields.length) entry.fields = previous.fields;
  }
  const finishedAt = Date.now();
  const publisherFailures = publishers
    ? Object.values(publishers).filter(p=>p.status!=="ok" && p.status!=="inactive").length : 7;
  const partial = !medical || publisherFailures>0 || !calendar || failed.length > 0 ||
    Object.values(directories).some(state=>state!=="ok" && state!=="reviewed");
  const record = {
    day, startedAt, finishedAt, directories, calendar, portal, partial, publishers, publisherFailures, medical,
    successAt: partial ? prior.successAt ?? 0 : finishedAt,
    portalSuccessAt: failed.length ? prior.portalSuccessAt ?? 0 : finishedAt,
  };
  const updated = await sql(`update local_refresh set payload=$2,updated_at=now()
    where id=$1 and (payload::jsonb->>'day') = $3::text
      and (payload::jsonb->>'startedAt')::bigint = $4::bigint
      and (payload::jsonb->>'finishedAt')::bigint = 0
      and (now() at time zone 'Asia/Seoul')::date = $3::text::date returning id`,
    [id, JSON.stringify(record), day, startedAt]);
  if (!updated.length) throw Error("Daily check could not be published");
  return {
    state: partial ? "partial" as const : "complete" as const,
    directories, calendar, changed, publisherFailures, failed: failed.length, attempted: portal.attempted,
  };
}
