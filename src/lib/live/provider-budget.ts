// The three counters below belong to this application's production reads.
// They are spending limits we choose, not claims about provider entitlements.
// Existing local_refresh permissions suffice. No user, key, URL, IP, school,
// service ID or provider response is ever included in a database parameter.
import { sql } from "@/lib/db";

export const policy = {
  neis: 900,
  gg: 240,
  gov24: 54,
} as const;
type Provider = keyof typeof policy;
const hour = 3_600_000;
const day = 24 * hour;
const zone = 9 * hour;
const id = (provider: Provider) => "origin-budget-v1-" + provider;
const dayNumber = (now: number) => Math.floor((now + zone) / day);
export const nextSeoulMidnight = (now: number) => (dayNumber(now) + 1) * day - zone;

export class BudgetWait extends Error {
  readonly until: number;
  constructor(until: number) {
    super("Origin temporarily paused");
    this.until = until;
  }
}

// Only active multi-page reads get a small pack. The whole pack is deducted
// before sending the first request. Lost or expired units are never refunded.
type Grant = { left: number; day: number; expires: number };
type Lane = { grant?: Grant; waiting?: Promise<Grant>; until: number };
const lanes: Partial<Record<Provider, Lane>> = {};
function bucket(provider: Provider) {
  return lanes[provider] ??= { until: 0 } as Lane;
}

// ON CONFLICT takes the row lock before evaluating this guard. No separate
// read/check/write race and no writable schema or new table on cold starts.
const reserve = `
  insert into local_refresh as current_budget (id,payload,updated_at)
  select $1, jsonb_build_object('day',$2::integer,'used',$3::integer,'until',0)::text, now()
    where floor((extract(epoch from now()) + 32400) / 86400) = $2::integer
  on conflict (id) do update
    set payload = jsonb_build_object('day',$2::integer,'until',0,'used',
      $3::integer + case when (current_budget.payload::jsonb->>'day')::integer = $2::integer
                         then (current_budget.payload::jsonb->>'used')::integer else 0 end)::text,
        updated_at = now()
    where (current_budget.payload::jsonb->>'until')::bigint <= $4::bigint
      and ((current_budget.payload::jsonb->>'day')::integer < $2::integer
        or ((current_budget.payload::jsonb->>'day')::integer = $2::integer
          and (current_budget.payload::jsonb->>'used')::integer between 0 and $5::integer - $3::integer))
  returning id`;

async function allocate(provider: Provider, count: number, now=Date.now()): Promise<Grant> {
  const day = dayNumber(now);
  const rows = await sql(reserve, [id(provider), day, count, now, policy[provider]]);
  if (!rows.length) {
    // Only exhaustion or an active block reaches this read, at most once per
    // warm lane before its retry deadline. Rejections do not write the row.
    const [hit] = await sql<{payload:string}>("select payload from local_refresh where id=$1", [id(provider)]);
    const current = JSON.parse(hit?.payload ?? "{}");
    if (Number.isSafeInteger(current.until) && current.until > now) throw new BudgetWait(current.until);
    if (current.day === day && Number.isSafeInteger(current.used) && current.used + count > policy[provider]) {
      if (count > 1 && current.used < policy[provider]) return allocate(provider,1);
      throw new BudgetWait(nextSeoulMidnight(now));
    }
    throw new BudgetWait(now + 60_000);
  }
  return { day, left: count, expires: Math.min(now + 20_000, nextSeoulMidnight(now)) };
}

export async function claimOrigin(provider: Provider, bulk: boolean, deadline=Infinity): Promise<number> {
  const state = bucket(provider);
  for (;;) {
    const now = Date.now();
    if (now>=deadline) return 0;
    if (state.until > now) throw new BudgetWait(state.until);
    const grant = state.grant;
    if (grant && grant.day === dayNumber(now) && grant.expires > now && grant.left > 0) {
      grant.left--;
      return grant.expires;
    }
    if (!state.waiting) {
      const count = provider === "gov24" ? 3 : bulk ? 4 : 1;
      state.waiting = allocate(provider,count,now).then(issued => {
        if (state.until <= Date.now()) state.grant = issued;
        return issued;
      }).catch((error: unknown) => {
        state.until = Math.max(state.until, error instanceof BudgetWait ? error.until : Date.now() + 60_000);
        throw new BudgetWait(state.until);
      }).finally(() => { state.waiting = undefined; });
    }
    await state.waiting;
  }
}

export async function holdOrigin(provider: Provider, until: number) {
  const state = bucket(provider);
  if (state.until >= until || until <= Date.now()) return;
  state.grant = undefined;
  state.until = until;
  // A shorter Retry-After in a concurrent response may not lower the deadline.
  await sql(`update local_refresh set updated_at=now(),
    payload=(payload::jsonb || jsonb_build_object('until',$2::bigint))::text
    where id=$1 and (payload::jsonb->>'until')::bigint < $2::bigint`,[id(provider),until]);
}
