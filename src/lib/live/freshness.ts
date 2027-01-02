import { sql } from "@/lib/db";
import { busProxyBase, providerFetch } from "@/lib/live/proxy";
import { freshnessView, type FreshnessRow, type RelayStats, type ServiceStats } from "@/lib/live/freshness-view";

// Filter by the primary key, then project only job times, status, counts
// and release field names. No compressed directories or school data leave SQL.
export async function summaries() {
  return sql<FreshnessRow>(`with selected as (
      select id, payload::jsonb as p, floor(extract(epoch from updated_at)*1000)::bigint as saved
        from local_refresh where id in (
          'daily-data-check-v1','public-directory-v1-jobs','public-directory-v1-pay',
          'public-directory-v1-academies','public-directory-v1-benefits','neis-school-calendar-v1',
          'medical-directory-v1-clinic','medical-directory-v1-pharmacy',
          'origin-budget-v1-neis','origin-budget-v1-gg','origin-budget-v1-gov24'
        )
    )
    select id, jsonb_build_object('saved',saved,'day',p->'day','successAt',p->'successAt') ||
      case when id='daily-data-check-v1' then jsonb_build_object(
        'startedAt',p->'startedAt','finishedAt',p->'finishedAt','partial',p->'partial',
        'publishers',p->'publishers','publisherFailures',p->'publisherFailures',
        'medical',p->'medical','directories',p->'directories','calendar',p->'calendar','portal',p->'portal','portalSuccessAt',p->'portalSuccessAt')
      when id='neis-school-calendar-v1' then
        case when p->'progress'->>'day' is not null then
          jsonb_build_object('coverageDay',p->'progress'->'day','checked',p->'progress'->'checked',
            'successful',p->'progress'->'successful','timedOut',p->'progress'->'timedOut')
        else (select jsonb_build_object('checked',count(*),'successful',count(*) filter (where value->>'status'='ok'))
         from jsonb_each(p->'sources')) end
      when id like 'medical-directory-v1-%' then jsonb_build_object(
        'successAt',p->'at','count',p->'count','bodyPresent',p ? 'body')
      when id like 'origin-budget-%' then jsonb_build_object('used',p->'used','until',p->'until')
      else jsonb_build_object(
        'status',p->'status','attemptedAt',p->'attemptedAt','retryAt',p->'retryAt',
        'count',p->'count','expires',p->'expires','bodyPresent',p ? 'body',
        'partialCount',p->'partialCount','partialExpires',p->'partialExpires','reason',p->'reason')
      end as metrics from selected`);
}

async function readRelay<T>(path:"/its/status"|"/ops/status"):Promise<T|null> {
  const base = busProxyBase("osan-twin.vercel.app");
  if (!base) return null;
  const res = await providerFetch(base+path,{
    headers:{Accept:"application/json"}, signal:AbortSignal.timeout(5000), redirect:"error", cache:"no-store",
  });
  return res.ok ? await res.json() : null;
}

// An outage in either source must not take down the other or usage counts.
export async function freshness(extended=false) {
  const [rows,relay,services] = await Promise.all([
    summaries().catch(()=>null),
    readRelay<RelayStats>("/its/status").catch(()=>null),
    // v1 of the Mac viewer accepts at most twelve budget counters.
    extended ? readRelay<ServiceStats>("/ops/status").catch(()=>null) : undefined,
  ]);
  return freshnessView(Date.now(),rows,relay,services);
}
