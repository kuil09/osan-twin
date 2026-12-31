import { NextResponse } from "next/server";
import { communityEnabled } from "@/lib/community-mode";
import { requireIdentity, withVisitorCookie } from "@/lib/visitor";
import { sql, sqlTransaction } from "@/lib/db";
import {
  communityInput, error, exactFields, invalid, isId, json, limited,
  lockSubmission, publicShop, reportKinds, shopIds, unavailable,
} from "@/lib/community-policy";

export const dynamic = "force-dynamic";

type Report = {
  id: string; kind: string; target_id: string; created_at: string;
  expires_at: string; yes_count: number; no_count: number;
};
// Never reflect legacy free text or coordinates that were supplied by the visitor.
function publicReport(row:Report) {
  const shop = publicShop(row.target_id);
  if (!shop || !reportKinds.includes(row.kind)) return null;
  return {...row, target_type:"place", lat:shop.lat, lon:shop.lon, note:null};
}
const columns = "id, kind, target_id, created_at, expires_at, yes_count, no_count";
const active = "hidden=false and expires_at > clock_timestamp() and target_type='place'";

export async function GET(request:Request) {
  if (!communityEnabled) return json({ reports: [] });
  const id = request ? new URL(request.url).searchParams.get("placeId") : null;
  if (id!==null && !publicShop(id)) return invalid();
  const rows = await sql<Report>(
    `select ${columns} from reports where ${active} and target_id=any($1::text[]) and kind=any($2::text[])
     order by created_at desc limit 80`, [id?[id]:shopIds,reportKinds],
  );
  return json({reports:rows.map(publicReport).filter(Boolean)});
}

async function respond(id:string, visitor:string, choice:"yes"|"no"|"flag") {
  return sqlTransaction(async query => {
    // Lock before checking counts. A third flag must hide the row even when
    // several votes and flags arrive together.
    const [report] = await query<Report>(
      `select ${columns} from reports where id=$1 and ${active} for update`, [id],
    );
    if (!report || !publicReport(report)) return error(404,"이 제보는 더 이상 확인할 수 없습니다.");
    if (choice==="flag") {
      const flags = await query(
        "insert into report_flags(report_id,reporter) values ($1,$2) on conflict do nothing returning report_id",
        [id,visitor],
      );
      if (!flags.length) return error(409,"이미 신고한 제보입니다.");
      await query("update reports set hidden=true where id=$1 and (select count(*) from report_flags where report_id=$1)>=3",[id]);
      return json({ok:true});
    }
    const votes = await query(
      "insert into report_votes(report_id,voter,vote) values ($1,$2,$3) on conflict do nothing returning report_id",
      [id,visitor,choice],
    );
    if (!votes.length) return error(409,"이미 의견을 남긴 제보입니다.");
    const counter = choice==="yes" ? "yes_count" : "no_count";
    const [updated] = await query<Report>(
      `update reports set ${counter}=${counter}+1 where id=$1 returning ${columns}`, [id],
    );
    return json({report:publicReport(updated)});
  });
}

export async function POST(request: Request) {
  if (!communityEnabled) return unavailable();
  const input = await communityInput(request);
  if (input instanceof NextResponse) return input;
  const identity = requireIdentity(request);
  const {report_id:id, vote, flag, kind} = input;
  if (isId(id)) {
    if (exactFields(input,"report_id","flag") && flag===true)
      return withVisitorCookie(await respond(id,identity.sub,"flag"),identity);
    if (exactFields(input,"report_id","vote") && (vote==="yes" || vote==="no"))
      return withVisitorCookie(await respond(id,identity.sub,vote),identity);
    return invalid();
  }
  const shop = publicShop(input.target_id);
  if (!exactFields(input,"kind","target_id") || !shop || typeof kind!=="string" || !reportKinds.includes(kind)) return invalid();
  const response = await sqlTransaction(async query => {
    await lockSubmission(query,"report",shop.id,identity.sub);
    const [state] = await query<{duplicate:boolean; limited:boolean}>(
      `select exists(select from reports where target_id=$1 and kind=$2 and expires_at>now()) as duplicate,
        (select count(*) from reports where target_id=$1 and created_at > now()-interval '1 hour') >= 5
        or (select count(*) from reports where reporter=$3 and created_at > now()-interval '1 hour') >= 5 as limited`,
      [shop.id,kind,identity.sub],
    );
    if (state.duplicate) return error(409,"이미 접수한 제보입니다.");
    if (state.limited) return limited();
    const [row] = await query<{id:string;expires_at:string}>(
      `insert into reports (id, kind, target_type, target_id, lat, lon, reporter, expires_at)
       values ($1,$2,'place',$3,$4,$5,$6,now() + interval '6 hours') returning id,expires_at`,
      [crypto.randomUUID(),kind,shop.id,shop.lat,shop.lon,identity.sub],
    );
    return json(row);
  });
  return withVisitorCookie(response,identity);
}
