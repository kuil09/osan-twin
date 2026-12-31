import { NextResponse } from "next/server";
import { canModerate } from "@/lib/moderation";
import { communityEnabled } from "@/lib/community-mode";
import { requireIdentity, withVisitorCookie } from "@/lib/visitor";
import { sql, sqlTransaction } from "@/lib/db";
import {
  communityInput, error, exactFields, invalid, isId, json, limited,
  lockSubmission, proposal, publicShop, shopIds, unavailable,
} from "@/lib/community-policy";

export const dynamic = "force-dynamic";
const forbidden = () => error(403, "관리자 인증이 필요합니다.");

export async function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  const review = params.get("review") === "1";
  if (review && (!communityEnabled || !canModerate(request))) return forbidden();
  if (!communityEnabled) return json({ posts: [] });
  const placeId = params.get("placeId");
  if (placeId !== null && !publicShop(placeId)) return invalid();
  const rows = await sql<{id:string; place_id:string; body:string; status:string; created_at:string}>(
    `select id, place_id, body, status, created_at from owner_posts
     where status = $1 and place_id = any($2::text[])
       and created_at > now() - interval '30 days'
     order by created_at desc limit 40`,
    [review ? "pending" : "published", placeId ? [placeId] : shopIds],
  );
  const posts = rows.filter(row => proposal(row.body)).map(row => ({
    ...row, place_name: publicShop(row.place_id)?.name,
  }));
  return json({posts, review});
}

export async function POST(request: Request) {
  if (!communityEnabled) return unavailable();
  const input = await communityInput(request);
  if (input instanceof NextResponse) return input;
  if (!exactFields(input, "place_id", "body")) return invalid();
  const shop = publicShop(input.place_id);
  if (!shop) return invalid();
  const text = proposal(input.body);
  if (!text) return error(400, "연락처·주소·링크 없이 가게 소식을 200자 이내로 작성해 주세요.");

  const identity = requireIdentity(request);
  const response = await sqlTransaction(async query => {
    await lockSubmission(query, "post", shop.id, identity.sub);
    const [state] = await query<{duplicate:boolean; limited:boolean}>(
      `select exists(select from owner_posts where place_id=$1 and body=$2
          and created_at > now() - interval '24 hours') as duplicate,
        (select count(*) from owner_posts where place_id=$1 and created_at > now() - interval '1 hour') >= 3
        or (select count(*) from owner_posts where author=$3 and created_at > now() - interval '1 hour') >= 3 as limited`,
      [shop.id, text, identity.sub],
    );
    if (state.duplicate) return error(409, "이미 접수한 가게 소식입니다.");
    if (state.limited) return limited();
    const id = crypto.randomUUID();
    await query(
      `insert into owner_posts (id, place_id, place_name, body, author, status) values ($1, $2, $3, $4, $5, 'pending')`,
      [id, shop.id, shop.name, text, identity.sub],
    );
    return json({id, status:"pending"});
  });
  return withVisitorCookie(response, identity);
}

export async function PATCH(request: Request) {
  if (!communityEnabled || !canModerate(request)) return forbidden();
  const input = await communityInput(request);
  if (input instanceof NextResponse) return input;
  const {id,status} = input;
  if (!exactFields(input,"id","status") || !isId(id) || (status !== "published" && status !== "rejected")) return invalid();
  return sqlTransaction(async query => {
    const [pending] = await query<{place_id:string; body:string}>(
      "select place_id, body from owner_posts where id=$1 and status='pending' and created_at > now() - interval '30 days' for update", [id],
    );
    if (!pending) return error(404, "검토할 소식이 없습니다.");
    if (status==="published" && (!publicShop(pending.place_id) || !proposal(pending.body))) return invalid();
    await query("update owner_posts set status=$2 where id=$1 and status='pending'", [id,status]);
    return json({id,status});
  });
}
